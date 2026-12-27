// Byte helpers for way W2. No state, no clock, no randomness.

import type { MediaInput } from '../../core/types.ts';

export function u16(b: Uint8Array, at: number, little = false): number {
  const x = b[at] ?? 0;
  const y = b[at + 1] ?? 0;
  return little ? x | (y << 8) : (x << 8) | y;
}

export function u32(b: Uint8Array, at: number, little = false): number {
  const w = little
    ? (b[at] ?? 0) | ((b[at + 1] ?? 0) << 8) | ((b[at + 2] ?? 0) << 16) | ((b[at + 3] ?? 0) << 24)
    : ((b[at] ?? 0) << 24) | ((b[at + 1] ?? 0) << 16) | ((b[at + 2] ?? 0) << 8) | (b[at + 3] ?? 0);
  return w >>> 0;
}

/** Big-endian 64-bit as a number; exact up to 2^53, which is far past any file a phone holds. */
export function u64(b: Uint8Array, at: number): number {
  return u32(b, at) * 4294967296 + u32(b, at + 4);
}

export function ascii(b: Uint8Array, at: number, length: number): string {
  let s = '';
  const end = Math.min(b.length, at + length);
  for (let i = at; i < end; i++) s += String.fromCharCode(b[i] as number);
  return s;
}

export function startsWithAscii(b: Uint8Array, text: string, at = 0): boolean {
  if (b.length < at + text.length) return false;
  for (let i = 0; i < text.length; i++) {
    if (b[at + i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

export function count(n: number, unit = 'bytes'): string {
  return `${String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')} ${unit}`;
}

/** A window over a MediaInput, so a walker can ask for small ranges without one read per byte. */
export class Reader {
  readonly input: MediaInput;
  readonly size: number;
  private windowStart = 0;
  private window: Uint8Array = new Uint8Array(0);
  private static readonly WINDOW = 65536;

  constructor(input: MediaInput) {
    this.input = input;
    this.size = input.size;
  }

  /** Bytes [offset, offset + length), shorter at the end of the file. */
  async bytes(offset: number, length: number): Promise<Uint8Array> {
    if (offset < 0 || length <= 0 || offset >= this.size) return new Uint8Array(0);
    const want = Math.min(length, this.size - offset);
    if (want > Reader.WINDOW) return this.input.read(offset, want);
    if (offset < this.windowStart || offset + want > this.windowStart + this.window.length) {
      this.windowStart = offset;
      this.window = await this.input.read(offset, Math.max(want, Reader.WINDOW));
    }
    const from = offset - this.windowStart;
    return this.window.subarray(from, Math.min(this.window.length, from + want));
  }
}

/** The picture signatures W2 can confirm for an embedded item, by the MIME type the record gives it. */
export function matchesMime(mime: string, head: Uint8Array): boolean {
  switch (mime.toLowerCase()) {
    case 'image/jpeg':
    case 'image/jpg':
      return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
    case 'image/png':
      return head[0] === 0x89 && startsWithAscii(head, 'PNG', 1);
    case 'image/heic':
    case 'image/heif':
    case 'image/avif':
      return startsWithAscii(head, 'ftyp', 4);
    default:
      return false;
  }
}
