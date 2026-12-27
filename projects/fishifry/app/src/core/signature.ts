// Decides, from the container signature alone, whether bytes are a picture or a video.
// Deterministic: the same first bytes always give the same answer. No content sniffing beyond the signature.

import type { Container } from './types.ts';

/** How many leading bytes the gate hands to `detect`. */
export const HEAD_LENGTH = 4096;

export const ACCEPTED =
  'JPEG, PNG, GIF, WebP, TIFF/DNG, HEIF/HEIC/AVIF, MP4/MOV, WebM/Matroska';

export type Detection =
  | { ok: true; container: Container }
  | { ok: false; reason: string };

const PICTURE_BRANDS: ReadonlySet<string> = new Set([
  'heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'hevm', 'hevs',
  'mif1', 'msf1', 'avif', 'avis',
]);

const AUDIO_BRANDS: ReadonlySet<string> = new Set(['M4A ', 'M4B ', 'M4P ', 'F4A ', 'F4B ']);

const VIDEO_BRANDS: ReadonlySet<string> = new Set([
  'isom', 'iso2', 'iso3', 'iso4', 'iso5', 'iso6', 'iso7', 'iso8', 'iso9',
  'mp41', 'mp42', 'mp71', 'avc1', 'hvc1', 'hev1', 'av01',
  'M4V ', 'M4VH', 'M4VP', 'f4v ', 'F4V ', 'qt  ',
  '3gp4', '3gp5', '3gp6', '3gp7', '3ge6', '3ge7', '3gg6', '3g2a', '3g2b', '3g2c',
  'mmp4', 'dash', 'msdh', 'msix', 'cmfc', 'cmf2', 'piff', 'isml', 'MSNV', 'XAVC',
]);

/** First atoms of a QuickTime movie written without a file-type box. */
const QUICKTIME_FIRST_ATOMS: ReadonlySet<string> = new Set(['moov', 'mdat', 'wide', 'free', 'skip', 'pnot']);

function startsWith(head: Uint8Array, bytes: readonly number[], at = 0): boolean {
  if (head.length < at + bytes.length) return false;
  for (let i = 0; i < bytes.length; i++) {
    if (head[at + i] !== bytes[i]) return false;
  }
  return true;
}

function ascii(head: Uint8Array, at: number, length: number): string {
  let s = '';
  for (let i = at; i < at + length && i < head.length; i++) {
    s += String.fromCharCode(head[i] as number);
  }
  return s;
}

function u16(head: Uint8Array, at: number, little: boolean): number {
  const a = head[at] as number;
  const b = head[at + 1] as number;
  return little ? a | (b << 8) : (a << 8) | b;
}

function u32(head: Uint8Array, at: number, little: boolean): number {
  const a = head[at] as number;
  const b = head[at + 1] as number;
  const c = head[at + 2] as number;
  const d = head[at + 3] as number;
  return little
    ? (a | (b << 8) | (c << 16) | (d << 24)) >>> 0
    : ((a << 24) | (b << 16) | (c << 8) | d) >>> 0;
}

export function hex(head: Uint8Array, count = 16): string {
  const parts: string[] = [];
  for (let i = 0; i < count && i < head.length; i++) {
    parts.push((head[i] as number).toString(16).padStart(2, '0'));
  }
  return parts.join(' ');
}

function printable(brand: string): string {
  return brand.replace(/[^\x20-\x7e]/g, '?');
}

function tiff(head: Uint8Array): Container {
  const little = head[0] === 0x49;
  const order = little ? 'II' : 'MM';
  // DNG is TIFF with a DNGVersion tag (0xC612) in the first directory. Looked for only if that directory is inside the head.
  const ifd = u32(head, 4, little);
  if (ifd >= 8 && ifd + 2 <= head.length) {
    const entries = u16(head, ifd, little);
    for (let i = 0; i < entries; i++) {
      const at = ifd + 2 + i * 12;
      if (at + 12 > head.length) break;
      if (u16(head, at, little) === 0xc612) {
        return {
          format: 'dng',
          kind: 'picture',
          mime: 'image/x-adobe-dng',
          detail: `TIFF header (${order}, 42) with a DNGVersion tag in the first directory`,
        };
      }
    }
  }
  return { format: 'tiff', kind: 'picture', mime: 'image/tiff', detail: `TIFF header (${order}, 42)` };
}

function isoBmff(head: Uint8Array): Detection {
  const size = u32(head, 0, false);
  if (size < 16) {
    return { ok: false, reason: `file-type box is ${size} bytes long, too short to name a brand` };
  }
  const major = ascii(head, 8, 4);
  const compatible: string[] = [];
  const end = Math.min(size, head.length);
  for (let at = 16; at + 4 <= end; at += 4) compatible.push(ascii(head, at, 4));
  const listed = `major brand '${printable(major)}'` +
    (compatible.length > 0 ? `, compatible ${compatible.map((b) => `'${printable(b)}'`).join(' ')}` : '');

  if (AUDIO_BRANDS.has(major)) {
    return { ok: false, reason: `ISO base media file with ${listed}: an audio file, not a picture or video` };
  }
  let decided: string | undefined;
  if (PICTURE_BRANDS.has(major) || VIDEO_BRANDS.has(major)) {
    decided = major;
  } else {
    decided = compatible.find((b) => PICTURE_BRANDS.has(b)) ?? compatible.find((b) => VIDEO_BRANDS.has(b));
  }
  if (decided === undefined) {
    return { ok: false, reason: `ISO base media file with ${listed}: no brand of a known picture or video format` };
  }
  const detail = `ISO base media file-type box, ${listed}`;
  if (PICTURE_BRANDS.has(decided)) {
    if (decided === 'avif' || decided === 'avis') {
      return { ok: true, container: { format: 'avif', kind: 'picture', mime: 'image/avif', detail } };
    }
    const mime = decided === 'mif1' || decided === 'msf1' ? 'image/heif' : 'image/heic';
    return { ok: true, container: { format: 'heif', kind: 'picture', mime, detail } };
  }
  if (decided === 'qt  ') {
    return { ok: true, container: { format: 'mov', kind: 'video', mime: 'video/quicktime', detail } };
  }
  const mime = decided.startsWith('3g2') ? 'video/3gpp2' : decided.startsWith('3g') ? 'video/3gpp' : 'video/mp4';
  return { ok: true, container: { format: 'mp4', kind: 'video', mime, detail } };
}

/** Reads one EBML variable-length number. `keepMarker` is true for element ids, false for sizes. */
function vint(head: Uint8Array, at: number, keepMarker: boolean): { value: number; length: number } | undefined {
  const first = head[at];
  if (first === undefined || first === 0) return undefined;
  let length = 1;
  let mask = 0x80;
  while ((first & mask) === 0) {
    mask >>= 1;
    length++;
  }
  if (at + length > head.length) return undefined;
  let value = keepMarker ? first : first & (mask - 1);
  for (let i = 1; i < length; i++) {
    value = value * 256 + (head[at + i] as number);
  }
  return { value, length };
}

function ebml(head: Uint8Array): Detection {
  // EBML header: id 1A 45 DF A3, a size, then elements; DocType has id 42 82.
  const headerSize = vint(head, 4, false);
  if (headerSize === undefined) {
    return { ok: false, reason: 'EBML header with an unreadable size' };
  }
  let at = 4 + headerSize.length;
  const end = Math.min(head.length, at + headerSize.value);
  while (at < end) {
    const id = vint(head, at, true);
    if (id === undefined) break;
    const size = vint(head, at + id.length, false);
    if (size === undefined) break;
    const body = at + id.length + size.length;
    if (id.value === 0x4282) {
      const docType = ascii(head, body, Math.min(size.value, end - body)).replace(/\0+$/, '');
      const detail = `EBML header with DocType '${printable(docType)}'`;
      if (docType === 'webm') {
        return { ok: true, container: { format: 'webm', kind: 'video', mime: 'video/webm', detail } };
      }
      if (docType === 'matroska') {
        return { ok: true, container: { format: 'matroska', kind: 'video', mime: 'video/x-matroska', detail } };
      }
      return { ok: false, reason: `${detail}: not WebM or Matroska` };
    }
    at = body + size.value;
  }
  return { ok: false, reason: 'EBML header without a DocType in its first bytes' };
}

/** `head` is the first HEAD_LENGTH bytes of the file (fewer if the file is shorter). */
export function detect(head: Uint8Array): Detection {
  if (head.length === 0) {
    return { ok: false, reason: 'the file is empty' };
  }
  if (startsWith(head, [0xff, 0xd8, 0xff])) {
    return {
      ok: true,
      container: { format: 'jpeg', kind: 'picture', mime: 'image/jpeg', detail: 'JPEG start-of-image marker FF D8 FF' },
    };
  }
  if (startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { ok: true, container: { format: 'png', kind: 'picture', mime: 'image/png', detail: 'PNG signature' } };
  }
  if (head.length >= 6 && (ascii(head, 0, 6) === 'GIF87a' || ascii(head, 0, 6) === 'GIF89a')) {
    return {
      ok: true,
      container: { format: 'gif', kind: 'picture', mime: 'image/gif', detail: `GIF signature ${ascii(head, 0, 6)}` },
    };
  }
  if (head.length >= 12 && ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 4) === 'WEBP') {
    return {
      ok: true,
      container: { format: 'webp', kind: 'picture', mime: 'image/webp', detail: 'RIFF container of type WEBP' },
    };
  }
  if (head.length >= 8 && (startsWith(head, [0x49, 0x49, 0x2a, 0x00]) || startsWith(head, [0x4d, 0x4d, 0x00, 0x2a]))) {
    return { ok: true, container: tiff(head) };
  }
  if (head.length >= 16 && ascii(head, 4, 4) === 'ftyp') {
    return isoBmff(head);
  }
  if (startsWith(head, [0x1a, 0x45, 0xdf, 0xa3])) {
    return ebml(head);
  }
  if (head.length >= 8 && QUICKTIME_FIRST_ATOMS.has(ascii(head, 4, 4))) {
    const size = u32(head, 0, false);
    if (size === 1 || size >= 8) {
      const atom = ascii(head, 4, 4);
      return {
        ok: true,
        container: {
          format: 'mov',
          kind: 'video',
          mime: 'video/quicktime',
          detail: `QuickTime movie without a file-type box, first atom '${atom}'`,
        },
      };
    }
  }
  return {
    ok: false,
    reason: `the first bytes (${hex(head)}) match no picture or video container signature`,
  };
}
