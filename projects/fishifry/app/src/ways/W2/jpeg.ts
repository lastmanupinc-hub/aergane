// JPEG reader for way W2: walks the marker segments of the primary image to its EOI (ITU-T T.81),
// and reads the Exif thumbnail (CIPA DC-008, 1st IFD) and the MP Index (CIPA DC-007) where present.

import type { MediaInput } from '../../core/types.ts';
import { Reader, startsWithAscii, u16, u32 } from './bytes.ts';

export interface AppSegment {
  /** 0xE1 (APP1) or 0xE2 (APP2). */
  marker: number;
  payloadOffset: number;
  payloadLength: number;
}

export interface JpegWalk {
  ok: boolean;
  /** Why the walk stopped, when it did not reach EOI. */
  problem?: string;
  /** Offset just past the primary image's EOI marker. */
  end: number;
  width?: number;
  height?: number;
  app: AppSegment[];
}

function isFrameHeader(marker: number): boolean {
  return marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
}

/** In entropy-coded data 0xFF is followed by 0x00 (stuffing) or RSTn; anything else is the next marker. */
async function skipScan(reader: Reader, from: number): Promise<number> {
  let pos = from;
  for (;;) {
    const chunk = await reader.bytes(pos, 65536);
    if (chunk.length === 0) return -1;
    let moved = false;
    for (let i = 0; i < chunk.length; i++) {
      if (chunk[i] !== 0xff) continue;
      if (i === chunk.length - 1) {
        if (pos + i + 1 >= reader.size) return -1;
        pos += i;
        moved = true;
        break;
      }
      const next = chunk[i + 1] as number;
      if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) {
        i++;
        continue;
      }
      if (next === 0xff) continue;
      return pos + i;
    }
    if (!moved) pos += chunk.length;
  }
}

/** Walks one JPEG image that starts at `start`. Collects APP1 and APP2 segments and the frame size. */
export async function walkJpeg(reader: Reader, start = 0): Promise<JpegWalk> {
  const app: AppSegment[] = [];
  let width: number | undefined;
  let height: number | undefined;
  const fail = (problem: string): JpegWalk => ({ ok: false, problem, end: -1, width, height, app });

  const soi = await reader.bytes(start, 2);
  if (soi[0] !== 0xff || soi[1] !== 0xd8) return fail(`no SOI marker at offset ${start}`);
  let pos = start + 2;
  for (;;) {
    let two = await reader.bytes(pos, 2);
    if (two.length < 2) return fail(`the image ends at offset ${pos} before an EOI marker`);
    if (two[0] !== 0xff) return fail(`the byte at offset ${pos} is not a marker`);
    while (two[1] === 0xff) {
      pos += 1;
      two = await reader.bytes(pos, 2);
      if (two.length < 2) return fail(`the image ends at offset ${pos} before an EOI marker`);
    }
    const marker = two[1] as number;
    pos += 2;
    if (marker === 0xd9) return { ok: true, end: pos, width, height, app };
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) continue;
    if (marker === 0x00 || marker === 0xd8) return fail(`unexpected marker 0xFF${marker.toString(16).toUpperCase().padStart(2, '0')} at offset ${pos - 2}`);

    const lengthBytes = await reader.bytes(pos, 2);
    if (lengthBytes.length < 2) return fail(`the image ends at offset ${pos} inside a segment header`);
    const length = u16(lengthBytes, 0);
    if (length < 2) return fail(`a segment at offset ${pos - 2} gives the impossible length ${length}`);
    const payloadOffset = pos + 2;
    const payloadLength = length - 2;
    if (payloadOffset + payloadLength > reader.size) return fail(`a segment at offset ${pos - 2} runs past the end of the file`);

    if (marker === 0xe1 || marker === 0xe2) app.push({ marker, payloadOffset, payloadLength });
    if (isFrameHeader(marker) && width === undefined && payloadLength >= 5) {
      const frame = await reader.bytes(payloadOffset, 5);
      height = u16(frame, 1);
      width = u16(frame, 3);
    }
    pos = payloadOffset + payloadLength;
    if (marker === 0xda) {
      pos = await skipScan(reader, pos);
      if (pos < 0) return fail('the image data runs to the end of the file with no EOI marker');
    }
  }
}

export function memoryInput(bytes: Uint8Array): MediaInput {
  return {
    name: '',
    size: bytes.length,
    async read(offset, length) {
      const start = Math.min(Math.max(0, offset), bytes.length);
      return bytes.subarray(start, Math.min(bytes.length, start + Math.max(0, length)));
    },
  };
}

export interface ExifThumbnail {
  /** Offset in the file of the thumbnail's SOI. */
  offset: number;
  length: number;
  width?: number;
  height?: number;
}

/** The compressed thumbnail of the 1st IFD: tags JPEGInterchangeFormat (0x0201) and JPEGInterchangeFormatLength (0x0202). */
export async function exifThumbnail(payload: Uint8Array, payloadOffset: number): Promise<ExifThumbnail | undefined> {
  if (!startsWithAscii(payload, 'Exif\0\0')) return undefined;
  const base = 6;
  const little = payload[base] === 0x49 && payload[base + 1] === 0x49;
  const big = payload[base] === 0x4d && payload[base + 1] === 0x4d;
  if (!little && !big) return undefined;
  if (u16(payload, base + 2, little) !== 42) return undefined;
  const ifd0 = base + u32(payload, base + 4, little);
  if (ifd0 + 2 > payload.length) return undefined;
  const entries0 = u16(payload, ifd0, little);
  const nextAt = ifd0 + 2 + entries0 * 12;
  if (nextAt + 4 > payload.length) return undefined;
  const next = u32(payload, nextAt, little);
  if (next === 0) return undefined;
  const ifd1 = base + next;
  if (ifd1 + 2 > payload.length) return undefined;
  const entries1 = u16(payload, ifd1, little);
  let at: number | undefined;
  let length: number | undefined;
  for (let i = 0; i < entries1; i++) {
    const entry = ifd1 + 2 + i * 12;
    if (entry + 12 > payload.length) break;
    const tag = u16(payload, entry, little);
    if (tag === 0x0201) at = u32(payload, entry + 8, little);
    if (tag === 0x0202) length = u32(payload, entry + 8, little);
  }
  if (at === undefined || length === undefined || length === 0) return undefined;
  const from = base + at;
  if (from + length > payload.length) return undefined;
  const bytes = payload.subarray(from, from + length);
  const walk = await walkJpeg(new Reader(memoryInput(bytes)));
  return { offset: payloadOffset + from, length, width: walk.width, height: walk.height };
}

export interface MpImage {
  /** MP Type Code, 24 bits (CIPA DC-007 Table 4). */
  typeCode: number;
  typeName: string;
  size: number;
  /** Offset in the file of the image's SOI; 0 for the first individual image. */
  offset: number;
}

const MP_TYPES: ReadonlyMap<number, string> = new Map([
  [0x030000, 'Baseline MP Primary Image'],
  [0x010001, 'Large Thumbnail (Class 1, VGA equivalent)'],
  [0x010002, 'Large Thumbnail (Class 2, Full HD equivalent)'],
  [0x020001, 'Multi-Frame Image (Panorama)'],
  [0x020002, 'Multi-Frame Image (Disparity)'],
  [0x020003, 'Multi-Frame Image (Multi-Angle)'],
  [0x000000, 'Undefined'],
]);

/** The MP Index IFD of an APP2 "MPF\0" segment: one MP Entry (16 bytes) per individual image. */
export function mpIndex(payload: Uint8Array, payloadOffset: number): MpImage[] | undefined {
  if (!startsWithAscii(payload, 'MPF\0')) return undefined;
  const base = 4; // the MP Endian field: every MP offset is relative to it
  const little = payload[base] === 0x49 && payload[base + 1] === 0x49;
  const big = payload[base] === 0x4d && payload[base + 1] === 0x4d;
  if (!little && !big) return undefined;
  const ifd = base + u32(payload, base + 4, little);
  if (ifd + 2 > payload.length) return undefined;
  const entries = u16(payload, ifd, little);
  let images = 0;
  let entryAt = -1;
  let entryBytes = 0;
  for (let i = 0; i < entries; i++) {
    const entry = ifd + 2 + i * 12;
    if (entry + 12 > payload.length) break;
    const tag = u16(payload, entry, little);
    if (tag === 0xb001) images = u32(payload, entry + 8, little);
    if (tag === 0xb002) {
      entryBytes = u32(payload, entry + 4, little);
      entryAt = base + u32(payload, entry + 8, little);
    }
  }
  if (entryAt < 0 || images === 0 || entryBytes < images * 16) return undefined;
  const out: MpImage[] = [];
  for (let i = 0; i < images; i++) {
    const e = entryAt + i * 16;
    if (e + 16 > payload.length) return undefined;
    const typeCode = u32(payload, e, little) & 0xffffff;
    const size = u32(payload, e + 4, little);
    const relative = u32(payload, e + 8, little);
    out.push({
      typeCode,
      typeName: MP_TYPES.get(typeCode) ?? `code 0x${typeCode.toString(16).toUpperCase().padStart(6, '0')} (not in CIPA DC-007 Table 4)`,
      size,
      offset: relative === 0 ? 0 : payloadOffset + base + relative,
    });
  }
  return out;
}
