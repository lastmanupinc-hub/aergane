// CBOR (RFC 8949): a reader for claims, assertions and COSE, and a deterministic writer
// (shortest heads, map keys sorted by their encoded bytes) for the signed structure and for test vectors.

import { concat, toUtf8, utf8 } from './bytes.ts';

export class Tagged {
  tag: number;
  value: Cbor;
  constructor(tag: number, value: Cbor) {
    this.tag = tag;
    this.value = value;
  }
}

export type Cbor = number | bigint | string | boolean | null | undefined | Uint8Array | Cbor[] | Map<Cbor, Cbor> | Tagged;

const BREAK = Symbol('break');

class Reader {
  b: Uint8Array;
  o: number;
  depth = 0;
  constructor(b: Uint8Array, o: number) {
    this.b = b;
    this.o = o;
  }

  byte(): number {
    if (this.o >= this.b.length) throw new Error('CBOR ends early');
    return this.b[this.o++]!;
  }

  arg(info: number): number | bigint {
    if (info < 24) return info;
    if (info === 24) return this.byte();
    if (info === 25) return (this.byte() << 8) | this.byte();
    if (info === 26) return ((this.byte() << 24) | (this.byte() << 16) | (this.byte() << 8) | this.byte()) >>> 0;
    if (info === 27) {
      let v = 0n;
      for (let i = 0; i < 8; i++) v = (v << 8n) | BigInt(this.byte());
      return v <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : v;
    }
    throw new Error(`CBOR additional information ${info} is not valid here`);
  }

  take(n: number): Uint8Array {
    if (n < 0 || this.o + n > this.b.length) throw new Error('CBOR string runs past the end');
    const out = this.b.subarray(this.o, this.o + n);
    this.o += n;
    return out;
  }

  item(): Cbor | typeof BREAK {
    if (++this.depth > 64) throw new Error('CBOR is nested too deeply');
    try {
      const head = this.byte();
      const major = head >> 5;
      const info = head & 31;
      if (major === 7) {
        if (info === 20) return false;
        if (info === 21) return true;
        if (info === 22) return null;
        if (info === 23) return undefined;
        if (info === 31) return BREAK;
        if (info === 25 || info === 26 || info === 27) {
          const n = info === 25 ? 2 : info === 26 ? 4 : 8;
          const raw = this.take(n);
          const view = new DataView(raw.buffer, raw.byteOffset, n);
          if (n === 4) return view.getFloat32(0);
          if (n === 8) return view.getFloat64(0);
          const h = view.getUint16(0);
          const e = (h >> 10) & 31;
          const f = h & 1023;
          const v = e === 0 ? f * 2 ** -24 : e === 31 ? (f ? NaN : Infinity) : (f + 1024) * 2 ** (e - 25);
          return h & 0x8000 ? -v : v;
        }
        if (info === 24) { this.byte(); return undefined; }
        return undefined;
      }
      const indefinite = info === 31;
      if (indefinite && (major === 0 || major === 1 || major === 6)) throw new Error('CBOR indefinite length on a number or tag');
      const arg = indefinite ? 0 : this.arg(info);
      if (major === 0) return arg;
      if (major === 1) return typeof arg === 'bigint' ? -1n - arg : -1 - arg;
      if (major === 6) {
        const inner = this.item();
        if (inner === BREAK) throw new Error('CBOR break inside a tag');
        return new Tagged(Number(arg), inner);
      }
      if (typeof arg === 'bigint') throw new Error('CBOR length is too large');
      if (major === 2 || major === 3) {
        let bytes: Uint8Array;
        if (indefinite) {
          const parts: Uint8Array[] = [];
          for (;;) {
            const h = this.byte();
            if (h === 0xff) break;
            if (h >> 5 !== major || (h & 31) === 31) throw new Error('CBOR indefinite string has a wrong chunk');
            const n = this.arg(h & 31);
            if (typeof n === 'bigint') throw new Error('CBOR length is too large');
            parts.push(this.take(n));
          }
          bytes = concat(parts);
        } else {
          bytes = this.take(arg);
        }
        return major === 2 ? bytes : utf8(bytes);
      }
      if (major === 4) {
        const out: Cbor[] = [];
        for (let i = 0; indefinite || i < arg; i++) {
          const v = this.item();
          if (v === BREAK) { if (!indefinite) throw new Error('CBOR break in a definite array'); break; }
          out.push(v);
        }
        return out;
      }
      const out = new Map<Cbor, Cbor>();
      for (let i = 0; indefinite || i < arg; i++) {
        const k = this.item();
        if (k === BREAK) { if (!indefinite) throw new Error('CBOR break in a definite map'); break; }
        const v = this.item();
        if (v === BREAK) throw new Error('CBOR break in place of a map value');
        out.set(k, v);
      }
      return out;
    } finally {
      this.depth--;
    }
  }
}

/** Decodes one item that must fill the bytes exactly. */
export function decode(bytes: Uint8Array): Cbor {
  const r = new Reader(bytes, 0);
  const v = r.item();
  if (v === BREAK) throw new Error('CBOR starts with a break');
  if (r.o !== bytes.length) throw new Error('CBOR is followed by extra bytes');
  return v;
}

function head(major: number, n: number | bigint): Uint8Array {
  const m = major << 5;
  if (typeof n === 'number') {
    if (n < 24) return Uint8Array.of(m | n);
    if (n < 0x100) return Uint8Array.of(m | 24, n);
    if (n < 0x10000) return Uint8Array.of(m | 25, n >> 8, n & 255);
    if (n < 0x100000000) return Uint8Array.of(m | 26, n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
    n = BigInt(n);
  }
  const out = new Uint8Array(9);
  out[0] = m | 27;
  for (let i = 8; i >= 1; i--) { out[i] = Number(n & 255n); n >>= 8n; }
  return out;
}

function compareBytes(a: Uint8Array, b: Uint8Array): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
  return a.length - b.length;
}

export function encode(v: Cbor | { [key: string]: Cbor }): Uint8Array {
  if (v === null) return Uint8Array.of(0xf6);
  if (v === undefined) return Uint8Array.of(0xf7);
  if (v === false) return Uint8Array.of(0xf4);
  if (v === true) return Uint8Array.of(0xf5);
  if (typeof v === 'number') {
    if (!Number.isInteger(v)) {
      const out = new Uint8Array(9);
      out[0] = 0xfb;
      new DataView(out.buffer).setFloat64(1, v);
      return out;
    }
    return v >= 0 ? head(0, v) : head(1, -1 - v);
  }
  if (typeof v === 'bigint') return v >= 0n ? head(0, v) : head(1, -1n - v);
  if (typeof v === 'string') { const b = toUtf8(v); return concat([head(3, b.length), b]); }
  if (v instanceof Uint8Array) return concat([head(2, v.length), v]);
  if (v instanceof Tagged) return concat([head(6, v.tag), encode(v.value)]);
  if (Array.isArray(v)) return concat([head(4, v.length), ...v.map((x) => encode(x))]);
  const entries: [Cbor, Cbor][] = v instanceof Map ? [...v.entries()] : Object.entries(v);
  const pairs = entries.map(([k, x]) => [encode(k), encode(x)] as const).sort((a, b) => compareBytes(a[0], b[0]));
  return concat([head(5, pairs.length), ...pairs.flatMap(([k, x]) => [k, x])]);
}

// ---- typed access to decoded values --------------------------------------------------------------------

export function isMap(v: Cbor | undefined): v is Map<Cbor, Cbor> {
  return v instanceof Map;
}

export function get(v: Cbor | undefined, key: string | number): Cbor | undefined {
  return v instanceof Map ? v.get(key) : undefined;
}

export function str(v: Cbor | undefined): string | undefined {
  return typeof v === 'string' ? v : undefined;
}

export function bin(v: Cbor | undefined): Uint8Array | undefined {
  return v instanceof Uint8Array ? v : undefined;
}

export function list(v: Cbor | undefined): Cbor[] {
  return Array.isArray(v) ? v : [];
}
