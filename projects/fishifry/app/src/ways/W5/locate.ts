// Finds the embedded C2PA manifest store in a file, by the embedding rule of each container
// (C2PA specification, "Embedding manifests"): JPEG APP11, PNG caBX, ISO-BMFF `uuid` box, RIFF `C2PA` chunk,
// TIFF tag 0xCD41. A manifest kept outside the file (by link or sidecar) is never fetched.

import type { MediaInput } from '../../core/types.ts';
import { ascii, concat, hex, u16, u32, u32le, u64 } from './bytes.ts';

export interface Located {
  /** Every embedded manifest store found; more than one makes them all invalid (C2PA 14.5). */
  stores: Uint8Array[];
  /** How the file was read, for the evidence. */
  how: string;
}

/** The largest picture file W5 reads whole. */
export const WHOLE_FILE_LIMIT = 512 * 1024 * 1024;

export const C2PA_BMFF_UUID = 'd8fec3d61b0e483c92975828877ec481';

async function whole(input: MediaInput): Promise<Uint8Array> {
  if (input.size > WHOLE_FILE_LIMIT) throw new Error(`the file is larger than ${WHOLE_FILE_LIMIT} bytes`);
  const parts: Uint8Array[] = [];
  for (let o = 0; o < input.size; ) {
    const piece = await input.read(o, Math.min(4 * 1024 * 1024, input.size - o));
    if (piece.length === 0) break;
    parts.push(piece);
    o += piece.length;
  }
  return parts.length === 1 ? parts[0]! : concat(parts);
}

/** JPEG: APP11 segments in the JPEG XT box layout: CI 'JP', En (2), Z (4), LBox (4), TBox (4), payload. */
export function jpegStores(b: Uint8Array): Uint8Array[] {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) throw new Error('not a JPEG stream');
  const boxes = new Map<number, { parts: Map<number, Uint8Array>; header: Uint8Array }>();
  for (let o = 2; o + 4 <= b.length; ) {
    if (b[o] !== 0xff) throw new Error(`JPEG marker expected at ${o}`);
    const marker = b[o + 1]!;
    if (marker === 0xff) { o++; continue; }
    if (marker === 0xd9 || marker === 0xda) break; // EOI, or start of scan: no header segment follows
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { o += 2; continue; }
    const length = u16(b, o + 2);
    if (length < 2 || o + 2 + length > b.length) throw new Error(`JPEG segment at ${o} runs past the end`);
    const s = o + 4;
    const e = o + 2 + length;
    if (marker === 0xeb && e - s >= 16 && b[s] === 0x4a && b[s + 1] === 0x50) {
      const en = u16(b, s + 2);
      const z = u32(b, s + 4);
      const entry = boxes.get(en) ?? { parts: new Map<number, Uint8Array>(), header: b.subarray(s + 8, s + 16) };
      // Every segment repeats LBox and TBox; the payload follows them.
      entry.parts.set(z, b.subarray(s + 16, e));
      boxes.set(en, entry);
    }
    o = e;
  }
  const stores: Uint8Array[] = [];
  for (const en of [...boxes.keys()].sort((x, y) => x - y)) {
    const entry = boxes.get(en)!;
    if (ascii(entry.header, 4, 4) !== 'jumb') continue;
    const order = [...entry.parts.keys()].sort((x, y) => x - y);
    for (let i = 0; i < order.length; i++) {
      if (order[i] !== i + 1) throw new Error('the APP11 segments of a JUMBF box are not a complete sequence');
    }
    const box = concat([entry.header, ...order.map((z) => entry.parts.get(z)!)]);
    const declared = u32(box, 0);
    if (declared !== box.length) throw new Error('a JUMBF box in APP11 segments is incomplete');
    if (isStore(box)) stores.push(box);
  }
  return stores;
}

/** True when the JUMBF superbox's description says it is a C2PA manifest store. */
function isStore(box: Uint8Array): boolean {
  return box.length >= 8 + 8 + 16 + 1 && ascii(box, 12, 4) === 'jumd' && ascii(box, 16, 4) === 'c2pa';
}

/** PNG: one or more `caBX` chunks. */
export function pngStores(b: Uint8Array): Uint8Array[] {
  const stores: Uint8Array[] = [];
  for (let o = 8; o + 12 <= b.length; ) {
    const length = u32(b, o);
    const type = ascii(b, o + 4, 4);
    if (o + 12 + length > b.length) throw new Error(`PNG chunk ${type} runs past the end`);
    if (type === 'caBX') stores.push(b.subarray(o + 8, o + 8 + length));
    if (type === 'IEND') break;
    o += 12 + length;
  }
  return stores;
}

/** RIFF (WebP): a `C2PA` chunk inside the first RIFF chunk. */
export function riffStores(b: Uint8Array): Uint8Array[] {
  const stores: Uint8Array[] = [];
  if (b.length < 12 || ascii(b, 0, 4) !== 'RIFF') throw new Error('not a RIFF file');
  const end = Math.min(b.length, 8 + u32le(b, 4));
  for (let o = 12; o + 8 <= end; ) {
    const type = ascii(b, o, 4);
    const length = u32le(b, o + 4);
    if (o + 8 + length > b.length) throw new Error(`RIFF chunk ${type} runs past the end`);
    if (type === 'C2PA') stores.push(b.subarray(o + 8, o + 8 + length));
    o += 8 + length + (length & 1);
  }
  return stores;
}

/** TIFF and DNG: tag 52545 (0xCD41), type 7, in an IFD of the main chain. Classic TIFF only. */
export function tiffStores(b: Uint8Array): Uint8Array[] {
  const little = b[0] === 0x49;
  const r16 = (o: number) => (little ? b[o]! | (b[o + 1]! << 8) : u16(b, o));
  const r32 = (o: number) => (little ? u32le(b, o) : u32(b, o));
  if (b.length < 8 || r16(2) !== 42) throw new Error('not a classic TIFF file');
  const stores: Uint8Array[] = [];
  const seen = new Set<number>();
  for (let ifd = r32(4); ifd !== 0 && !seen.has(ifd); ) {
    seen.add(ifd);
    if (ifd + 2 > b.length) throw new Error('a TIFF directory lies past the end');
    const n = r16(ifd);
    if (ifd + 2 + n * 12 + 4 > b.length) throw new Error('a TIFF directory runs past the end');
    for (let i = 0; i < n; i++) {
      const e = ifd + 2 + i * 12;
      if (r16(e) !== 0xcd41) continue;
      const count = r32(e + 4);
      const at = count <= 4 ? e + 8 : r32(e + 8);
      if (at + count > b.length) throw new Error('the TIFF C2PA entry runs past the end');
      stores.push(b.subarray(at, at + count));
    }
    ifd = r32(ifd + 2 + n * 12);
  }
  return stores;
}

export interface BmffBox { type: string; start: number; header: number; end: number }

/** Reads one ISO-BMFF box header at `o`; `limit` is the end of its container. */
export async function bmffBoxAt(input: MediaInput, o: number, limit: number): Promise<BmffBox> {
  const h = await input.read(o, 16);
  if (h.length < 8) throw new Error(`a box header at ${o} runs past the end`);
  let size = u32(h, 0);
  const type = ascii(h, 4, 4);
  let header = 8;
  if (size === 1) {
    if (h.length < 16) throw new Error(`a box header at ${o} runs past the end`);
    size = u64(h, 8);
    header = 16;
  } else if (size === 0) {
    size = limit - o;
  }
  if (size < header || o + size > limit) throw new Error(`box ${type} at ${o} has an impossible length`);
  return { type, start: o, header, end: o + size };
}

export async function bmffTopLevel(input: MediaInput): Promise<BmffBox[]> {
  const out: BmffBox[] = [];
  for (let o = 0; o < input.size; ) {
    const box = await bmffBoxAt(input, o, input.size);
    out.push(box);
    o = box.end;
    if (out.length > 100000) throw new Error('too many top-level boxes');
  }
  return out;
}

/**
 * ISO-BMFF (HEIF, AVIF, MP4, MOV): a top-level `uuid` box with the C2PA extended type, FullBox version 0,
 * purpose string `manifest`, an 8-byte offset to the first `merkle` box, then the store.
 */
export async function bmffStores(input: MediaInput): Promise<Uint8Array[]> {
  const stores: Uint8Array[] = [];
  for (const box of await bmffTopLevel(input)) {
    if (box.type !== 'uuid' || box.end - box.start < box.header + 16 + 4 + 9 + 8) continue;
    const head = await input.read(box.start + box.header, 16 + 4 + 16);
    if (hex(head.subarray(0, 16)) !== C2PA_BMFF_UUID) continue;
    let z = 20;
    while (z < head.length && head[z] !== 0) z++;
    if (z >= head.length) continue;
    if (ascii(head, 20, z - 20) !== 'manifest') continue;
    const dataStart = box.start + box.header + z + 1 + 8;
    if (box.end - dataStart > WHOLE_FILE_LIMIT) throw new Error('the manifest box is too large');
    stores.push(await readAll(input, dataStart, box.end));
  }
  return stores;
}

async function readAll(input: MediaInput, start: number, end: number): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  for (let o = start; o < end; ) {
    const piece = await input.read(o, end - o);
    if (piece.length === 0) throw new Error('the file ends inside the manifest box');
    parts.push(piece);
    o += piece.length;
  }
  return parts.length === 1 ? parts[0]! : concat(parts);
}

/** The BMFF store may be followed by padding: cut it to the length its own superbox declares. */
export function trimStore(b: Uint8Array): Uint8Array {
  if (b.length >= 8) {
    const declared = u32(b, 0);
    if (declared >= 8 && declared <= b.length) return b.subarray(0, declared);
  }
  return b;
}

export const READABLE = 'JPEG, PNG, WebP, TIFF/DNG, HEIF/HEIC/AVIF, MP4/MOV';

/** Undefined when W5 has no embedding rule for the container. */
export async function locate(input: MediaInput): Promise<Located | undefined> {
  const format = input.container?.format;
  switch (format) {
    case 'jpeg':
      return { stores: jpegStores(await whole(input)), how: 'JPEG APP11 segments' };
    case 'png':
      return { stores: pngStores(await whole(input)), how: 'PNG caBX chunk' };
    case 'webp':
      return { stores: riffStores(await whole(input)), how: 'RIFF C2PA chunk' };
    case 'tiff':
    case 'dng':
      return { stores: tiffStores(await whole(input)), how: 'TIFF tag 0xCD41' };
    case 'heif':
    case 'avif':
    case 'mp4':
    case 'mov':
      return { stores: (await bmffStores(input)).map(trimStore), how: 'ISO-BMFF uuid box (C2PA), purpose manifest' };
    default:
      return undefined;
  }
}
