// DER (X.690) reader and a small writer: enough for X.509 certificates, OCSP status and test vectors.

import { concat } from './bytes.ts';

export interface Node {
  /** Tag number within its class. */
  tag: number;
  /** 0 universal, 1 application, 2 context, 3 private. */
  cls: number;
  constructed: boolean;
  /** The whole element, header included. */
  raw: Uint8Array;
  /** The contents only. */
  body: Uint8Array;
  children: Node[];
}

export function parse(b: Uint8Array, depth = 0): Node {
  const { node, end } = element(b, 0, depth);
  if (end !== b.length) throw new Error('DER element is followed by extra bytes');
  return node;
}

function element(b: Uint8Array, o: number, depth: number): { node: Node; end: number } {
  if (depth > 32) throw new Error('DER is nested too deeply');
  if (o + 2 > b.length) throw new Error('DER ends early');
  const first = b[o]!;
  const tag = first & 31;
  if (tag === 31) throw new Error('DER high tag numbers are not supported');
  let length = b[o + 1]!;
  let p = o + 2;
  if (length & 0x80) {
    const n = length & 0x7f;
    if (n === 0 || n > 4 || p + n > b.length) throw new Error('DER length is not valid');
    length = 0;
    for (let i = 0; i < n; i++) length = length * 256 + b[p + i]!;
    p += n;
  }
  const end = p + length;
  if (end > b.length) throw new Error('DER element runs past the end');
  const constructed = (first & 0x20) !== 0;
  const node: Node = { tag, cls: first >> 6, constructed, raw: b.subarray(o, end), body: b.subarray(p, end), children: [] };
  if (constructed) {
    for (let c = p; c < end; ) {
      const inner = element(b, c, depth + 1);
      node.children.push(inner.node);
      c = inner.end;
    }
  }
  return { node, end };
}

export function oid(n: Node | undefined): string {
  if (!n || n.cls !== 0 || n.tag !== 6 || n.body.length === 0) return '';
  const parts: number[] = [];
  let v = 0;
  for (let i = 0; i < n.body.length; i++) {
    v = v * 128 + (n.body[i]! & 0x7f);
    if (!(n.body[i]! & 0x80)) { parts.push(v); v = 0; }
  }
  const first = parts[0]!;
  const head = first < 40 ? [0, first] : first < 80 ? [1, first - 40] : [2, first - 80];
  return [...head, ...parts.slice(1)].join('.');
}

/** UTCTime or GeneralizedTime as milliseconds since 1970, or NaN. */
export function time(n: Node | undefined): number {
  if (!n || n.cls !== 0 || (n.tag !== 23 && n.tag !== 24)) return NaN;
  let s = '';
  for (const c of n.body) s += String.fromCharCode(c);
  const m = n.tag === 23 ? /^(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)Z$/.exec(s) : /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)(?:\.\d+)?Z$/.exec(s);
  if (!m) return NaN;
  let year = Number(m[1]);
  if (n.tag === 23) year += year >= 50 ? 1900 : 2000;
  return Date.UTC(year, Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]));
}

/** The bits of a BIT STRING that has no unused bits. */
export function bits(n: Node | undefined): Uint8Array | undefined {
  if (!n || n.cls !== 0 || n.tag !== 3 || n.body.length < 1) return undefined;
  return n.body.subarray(1);
}

/** An INTEGER's magnitude without its sign padding. */
export function unsigned(n: Node | undefined): Uint8Array | undefined {
  if (!n || n.cls !== 0 || n.tag !== 2) return undefined;
  let o = 0;
  while (o < n.body.length - 1 && n.body[o] === 0) o++;
  return n.body.subarray(o);
}

export function smallInt(n: Node | undefined): number | undefined {
  const u = unsigned(n);
  if (!u || u.length > 4) return undefined;
  let v = 0;
  for (const c of u) v = v * 256 + c;
  return v;
}

// ---- writer --------------------------------------------------------------------------------------------

export function der(tagByte: number, body: Uint8Array): Uint8Array {
  const n = body.length;
  const head = n < 0x80 ? [tagByte, n] : n < 0x100 ? [tagByte, 0x81, n] : n < 0x10000 ? [tagByte, 0x82, n >> 8, n & 255] : [tagByte, 0x83, n >> 16, (n >> 8) & 255, n & 255];
  return concat([Uint8Array.from(head), body]);
}

export const seq = (...parts: Uint8Array[]) => der(0x30, concat(parts));
export const set = (...parts: Uint8Array[]) => der(0x31, concat(parts));
export const octets = (b: Uint8Array) => der(0x04, b);
export const bitString = (b: Uint8Array) => der(0x03, concat([Uint8Array.of(0), b]));
export const nul = () => Uint8Array.of(0x05, 0x00);
export const bool = (v: boolean) => Uint8Array.of(0x01, 0x01, v ? 0xff : 0x00);
export const explicit = (n: number, inner: Uint8Array) => der(0xa0 | n, inner);

export function integer(v: number | Uint8Array): Uint8Array {
  let b: Uint8Array;
  if (typeof v === 'number') {
    const out: number[] = [];
    let x = v;
    do { out.unshift(x & 255); x = Math.floor(x / 256); } while (x > 0);
    b = Uint8Array.from(out);
  } else {
    b = v;
  }
  return der(0x02, b.length > 0 && b[0]! & 0x80 ? concat([Uint8Array.of(0), b]) : b);
}

export function oidDer(dotted: string): Uint8Array {
  const p = dotted.split('.').map(Number);
  const out: number[] = [];
  const push = (v: number) => {
    const stack = [v & 0x7f];
    for (v = Math.floor(v / 128); v > 0; v = Math.floor(v / 128)) stack.unshift((v & 0x7f) | 0x80);
    out.push(...stack);
  };
  push(p[0]! * 40 + p[1]!);
  for (const v of p.slice(2)) push(v);
  return der(0x06, Uint8Array.from(out));
}

export function utf8String(s: string): Uint8Array {
  return der(0x0c, new TextEncoder().encode(s));
}

export function generalizedTime(ms: number): Uint8Array {
  const d = new Date(ms);
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  const s = `${p(d.getUTCFullYear(), 4)}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
  return der(0x18, new TextEncoder().encode(s));
}
