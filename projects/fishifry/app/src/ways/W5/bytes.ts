// Byte helpers and hashing for W5. No dependency; the same result on every platform.

import type { MediaInput } from '../../core/types.ts';

export function u16(b: Uint8Array, o: number): number {
  return ((b[o]! << 8) | b[o + 1]!) >>> 0;
}

export function u32(b: Uint8Array, o: number): number {
  return ((b[o]! << 24) | (b[o + 1]! << 16) | (b[o + 2]! << 8) | b[o + 3]!) >>> 0;
}

export function u32le(b: Uint8Array, o: number): number {
  return ((b[o + 3]! << 24) | (b[o + 2]! << 16) | (b[o + 1]! << 8) | b[o]!) >>> 0;
}

/** A 64-bit big-endian length or offset. Throws past 2^53, which no file here reaches. */
export function u64(b: Uint8Array, o: number): number {
  const hi = u32(b, o);
  const lo = u32(b, o + 4);
  if (hi > 0x1fffff) throw new Error('a 64-bit field is larger than 2^53');
  return hi * 0x100000000 + lo;
}

export function u64be(value: number): Uint8Array {
  const out = new Uint8Array(8);
  const hi = Math.floor(value / 0x100000000);
  const lo = value >>> 0;
  out[0] = hi >>> 24; out[1] = (hi >>> 16) & 255; out[2] = (hi >>> 8) & 255; out[3] = hi & 255;
  out[4] = lo >>> 24; out[5] = (lo >>> 16) & 255; out[6] = (lo >>> 8) & 255; out[7] = lo & 255;
  return out;
}

export function ascii(b: Uint8Array, o: number, n: number): string {
  let s = '';
  for (let i = o; i < o + n && i < b.length; i++) s += String.fromCharCode(b[i]!);
  return s;
}

export function fromAscii(s: string): Uint8Array {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 255;
  return out;
}

const HEX = '0123456789abcdef';

export function hex(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i++) s += HEX[b[i]! >> 4]! + HEX[b[i]! & 15]!;
  return s;
}

export function fromHex(s: string): Uint8Array {
  const clean = s.replace(/[^0-9a-fA-F]/g, '');
  const out = new Uint8Array(clean.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.substr(i * 2, 2), 16);
  return out;
}

export function concat(parts: readonly Uint8Array[]): Uint8Array {
  let n = 0;
  for (const p of parts) n += p.length;
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

export function equal(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i]! ^ b[i]!;
  return d === 0;
}

const UTF8 = new TextDecoder('utf-8', { fatal: false });

export function utf8(b: Uint8Array): string {
  return UTF8.decode(b);
}

export function toUtf8(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

export function fromBase64(s: string): Uint8Array {
  const bin = atob(s.replace(/\s+/g, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** A copy whose buffer is a plain ArrayBuffer of exactly these bytes (what WebCrypto wants). */
export function plain(b: Uint8Array): ArrayBuffer {
  const out = new ArrayBuffer(b.length);
  new Uint8Array(out).set(b);
  return out;
}

// ---- hashing -------------------------------------------------------------------------------------------

export type HashAlg = 'sha256' | 'sha384' | 'sha512';

export function hashAlg(name: unknown): HashAlg | undefined {
  return name === 'sha256' || name === 'sha384' || name === 'sha512' ? name : undefined;
}

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

/** SHA-256 that takes the data in pieces, so a video is never held in memory. */
export class Sha256 {
  private h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  private block = new Uint8Array(64);
  private fill = 0;
  private length = 0;
  private w = new Uint32Array(64);

  update(data: Uint8Array): void {
    this.length += data.length;
    let o = 0;
    if (this.fill > 0) {
      const take = Math.min(64 - this.fill, data.length);
      this.block.set(data.subarray(0, take), this.fill);
      this.fill += take;
      o = take;
      if (this.fill < 64) return;
      this.compress(this.block, 0);
      this.fill = 0;
    }
    for (; o + 64 <= data.length; o += 64) this.compress(data, o);
    if (o < data.length) {
      this.block.set(data.subarray(o), 0);
      this.fill = data.length - o;
    }
  }

  digest(): Uint8Array {
    const bits = this.length * 8;
    const padLength = (this.fill < 56 ? 56 : 120) - this.fill;
    const pad = new Uint8Array(padLength + 8);
    pad[0] = 0x80;
    pad.set(u64be(bits), padLength);
    const total = this.length;
    this.update(pad);
    this.length = total;
    const out = new Uint8Array(32);
    for (let i = 0; i < 8; i++) {
      const v = this.h[i]!;
      out[i * 4] = v >>> 24; out[i * 4 + 1] = (v >>> 16) & 255; out[i * 4 + 2] = (v >>> 8) & 255; out[i * 4 + 3] = v & 255;
    }
    return out;
  }

  private compress(b: Uint8Array, o: number): void {
    const w = this.w;
    for (let i = 0; i < 16; i++) w[i] = u32(b, o + i * 4);
    for (let i = 16; i < 64; i++) {
      const x = w[i - 15]!;
      const y = w[i - 2]!;
      const s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
      const s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) | 0;
    }
    const h = this.h;
    let a = h[0]!, bb = h[1]!, c = h[2]!, d = h[3]!, e = h[4]!, f = h[5]!, g = h[6]!, hh = h[7]!;
    for (let i = 0; i < 64; i++) {
      const s1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + s1 + ch + K[i]! + w[i]!) | 0;
      const s0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & bb) ^ (a & c) ^ (bb & c);
      const t2 = (s0 + maj) | 0;
      hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = bb; bb = a; a = (t1 + t2) | 0;
    }
    h[0] = (h[0]! + a) | 0; h[1] = (h[1]! + bb) | 0; h[2] = (h[2]! + c) | 0; h[3] = (h[3]! + d) | 0;
    h[4] = (h[4]! + e) | 0; h[5] = (h[5]! + f) | 0; h[6] = (h[6]! + g) | 0; h[7] = (h[7]! + hh) | 0;
  }
}

const WEBCRYPTO_NAME: Record<HashAlg, string> = { sha256: 'SHA-256', sha384: 'SHA-384', sha512: 'SHA-512' };

/** The most a one-shot SHA-384/512 is allowed to hold in memory. */
export const ONE_SHOT_LIMIT = 256 * 1024 * 1024;

export interface Hasher {
  update(data: Uint8Array): void;
  digest(): Promise<Uint8Array>;
}

/** SHA-256 streams. SHA-384 and SHA-512 collect and use WebCrypto once, up to ONE_SHOT_LIMIT. */
export function hasher(alg: HashAlg): Hasher {
  if (alg === 'sha256') {
    const h = new Sha256();
    return { update: (d) => h.update(d), digest: async () => h.digest() };
  }
  const parts: Uint8Array[] = [];
  let total = 0;
  return {
    update(d) {
      total += d.length;
      if (total > ONE_SHOT_LIMIT) throw new Error(`${alg} over more than ${ONE_SHOT_LIMIT} bytes is not supported`);
      parts.push(d.slice());
    },
    async digest() {
      return new Uint8Array(await crypto.subtle.digest(WEBCRYPTO_NAME[alg], plain(concat(parts))));
    },
  };
}

export async function digest(alg: HashAlg, data: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest(WEBCRYPTO_NAME[alg], plain(data)));
}

export const CHUNK = 1024 * 1024;

/** Feeds bytes [start, end) of the file to the hasher, a chunk at a time. */
export async function feed(input: MediaInput, h: Hasher, start: number, end: number): Promise<void> {
  for (let o = start; o < end; ) {
    const piece = await input.read(o, Math.min(CHUNK, end - o));
    if (piece.length === 0) throw new Error(`the file ends at ${o}, before ${end}`);
    h.update(piece);
    o += piece.length;
  }
}
