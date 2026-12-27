// TIFF 6.0 directory reader, as far as a DNG needs it. Reads only the byte ranges it asks for.

import type { MediaInput } from '../../core/types.ts';

export interface Entry {
  tag: number;
  type: number;
  count: number;
  /** Absolute offset of the value bytes. */
  at: number;
}

export interface Ifd {
  offset: number;
  entries: Map<number, Entry>;
  /** Directories named by this directory's SubIFDs tag (330). */
  children: Ifd[];
}

export interface Tiff {
  little: boolean;
  /** Every directory: the top-level chain first to last, each followed by its children. */
  ifds: Ifd[];
}

/** A file that cannot be read as the TIFF it claims to be. */
export class Malformed extends Error {}

// Bytes per value for field types 1-13 (BYTE, ASCII, SHORT, LONG, RATIONAL, SBYTE, UNDEFINED, SSHORT, SLONG, SRATIONAL, FLOAT, DOUBLE, IFD).
const SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4];
const MAX_ENTRIES = 4096;
const MAX_IFDS = 64;
const MAX_VALUES = 1 << 21;

export async function bytes(input: MediaInput, offset: number, length: number): Promise<Uint8Array> {
  if (offset < 0 || length < 0 || offset + length > input.size) {
    throw new Malformed(`bytes ${offset} to ${offset + length} are outside the file (${input.size} bytes)`);
  }
  const got = await input.read(offset, length);
  if (got.length !== length) throw new Malformed(`asked for ${length} bytes at ${offset}, got ${got.length}`);
  return got;
}

function view(b: Uint8Array): DataView {
  return new DataView(b.buffer, b.byteOffset, b.byteLength);
}

export async function readTiff(input: MediaInput): Promise<Tiff> {
  const head = view(await bytes(input, 0, 8));
  const order = head.getUint16(0, false);
  if (order !== 0x4949 && order !== 0x4d4d) throw new Malformed('no TIFF byte-order mark');
  const little = order === 0x4949;
  if (head.getUint16(2, little) !== 42) throw new Malformed('TIFF version is not 42');

  const ifds: Ifd[] = [];
  const seen = new Set<number>();

  async function directory(offset: number, depth: number): Promise<{ ifd: Ifd; next: number }> {
    if (seen.has(offset)) throw new Malformed(`directory at ${offset} is linked twice`);
    if (ifds.length >= MAX_IFDS) throw new Malformed(`more than ${MAX_IFDS} directories`);
    seen.add(offset);
    const count = view(await bytes(input, offset, 2)).getUint16(0, little);
    if (count === 0 || count > MAX_ENTRIES) throw new Malformed(`directory at ${offset} has ${count} entries`);
    const body = view(await bytes(input, offset + 2, count * 12 + 4));
    const ifd: Ifd = { offset, entries: new Map(), children: [] };
    ifds.push(ifd);
    for (let i = 0; i < count; i++) {
      const p = i * 12;
      const type = body.getUint16(p + 2, little);
      const n = body.getUint32(p + 4, little);
      const size = (SIZE[type] ?? 0) * n;
      const at = size <= 4 ? offset + 2 + p + 8 : body.getUint32(p + 8, little);
      ifd.entries.set(body.getUint16(p, little), { tag: body.getUint16(p, little), type, count: n, at });
    }
    const sub = ifd.entries.get(330);
    if (sub && depth < 3) {
      for (const child of await numbers(input, { little, ifds }, sub)) {
        ifd.children.push((await directory(child, depth + 1)).ifd);
      }
    }
    return { ifd, next: body.getUint32(count * 12, little) };
  }

  let offset = head.getUint32(4, little);
  while (offset !== 0) offset = (await directory(offset, 0)).next;
  if (ifds.length === 0) throw new Malformed('no directory');
  return { little, ifds };
}

/** The values of one entry as numbers. Rationals are divided (denominator 0 gives NaN). ASCII and UNDEFINED come as bytes. */
export async function numbers(input: MediaInput, tiff: Pick<Tiff, 'little'> & Partial<Tiff>, entry: Entry): Promise<number[]> {
  const size = SIZE[entry.type];
  if (!size) throw new Malformed(`tag ${entry.tag} has unknown field type ${entry.type}`);
  if (entry.count > MAX_VALUES) throw new Malformed(`tag ${entry.tag} has ${entry.count} values`);
  const v = view(await bytes(input, entry.at, size * entry.count));
  const le = tiff.little;
  const out: number[] = new Array(entry.count);
  for (let i = 0; i < entry.count; i++) {
    const p = i * size;
    switch (entry.type) {
      case 1: case 2: case 7: out[i] = v.getUint8(p); break;
      case 3: out[i] = v.getUint16(p, le); break;
      case 4: case 13: out[i] = v.getUint32(p, le); break;
      case 5: { const d = v.getUint32(p + 4, le); out[i] = d === 0 ? NaN : v.getUint32(p, le) / d; break; }
      case 6: out[i] = v.getInt8(p); break;
      case 8: out[i] = v.getInt16(p, le); break;
      case 9: out[i] = v.getInt32(p, le); break;
      case 10: { const d = v.getInt32(p + 4, le); out[i] = d === 0 ? NaN : v.getInt32(p, le) / d; break; }
      case 11: out[i] = v.getFloat32(p, le); break;
      default: out[i] = v.getFloat64(p, le);
    }
  }
  return out;
}

export async function text(input: MediaInput, tiff: Tiff, entry: Entry | undefined): Promise<string> {
  if (!entry || entry.type !== 2) return '';
  const codes = await numbers(input, tiff, { ...entry, count: Math.min(entry.count, 200) });
  let s = '';
  for (const c of codes) {
    if (c === 0) break;
    s += c >= 32 && c < 127 ? String.fromCharCode(c) : '?';
  }
  return s.trim();
}
