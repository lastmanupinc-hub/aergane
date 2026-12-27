// The fixed PNG writer of the core (F-0010). 8 bits a sample, RGB or RGBA, with optional text fields.
// The pixel data is kept in stored (uncompressed) deflate blocks, so the same pixels and the same text always give
// the same file bytes on every device, and no compressor's choices enter the output.
//
// A text field is how a file fishifry makes states what it is (core/reversal.ts). `pngText` reads the fields back.

import type { Raster } from './types.ts';

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const BLOCK = 65535;

/** One text field: a keyword of 1 to 79 printable ASCII characters ("Software", "Description") and its text. */
export interface PngText {
  keyword: string;
  text: string;
}

export interface PngOptions {
  /** Samples a pixel in the buffer: 3 (RGB, the default) or 4 (RGBA, alpha not premultiplied). */
  channels?: 3 | 4;
  /** Written after the header and before the pixels, in the order given. */
  text?: readonly PngText[];
}

let crcTable: Uint32Array | undefined;

export function crc32(data: Uint8Array, from = 0, to = data.length): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = from; i < to; i++) c = crcTable[(c ^ data[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** True when every character can go into a tEXt chunk as it is: printable ASCII or a line feed. */
function plain(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c !== 0x0a && (c < 0x20 || c > 0x7e)) return false;
  }
  return true;
}

/**
 * The type and data of one text chunk. ASCII text goes into tEXt, which every reader shows; anything else goes into
 * iTXt as UTF-8, uncompressed, with no language tag. Which of the two is decided by the text alone.
 */
function textChunk(field: PngText): { type: string; data: Uint8Array } {
  const { keyword, text } = field;
  if (typeof keyword !== 'string' || typeof text !== 'string') throw new Error('a text field needs a keyword and a text');
  if (keyword.length < 1 || keyword.length > 79) throw new Error('a text keyword has 1 to 79 characters');
  if (!plain(keyword) || keyword.includes('\n')) throw new Error('a text keyword is printable ASCII');
  if (keyword.startsWith(' ') || keyword.endsWith(' ') || keyword.includes('  ')) {
    throw new Error('a text keyword has no leading, trailing or doubled space');
  }
  if (text.includes('\u0000')) throw new Error('a text field holds no zero character');
  const key = Uint8Array.from(keyword, (c) => c.charCodeAt(0));
  if (plain(text)) {
    const data = new Uint8Array(key.length + 1 + text.length);
    data.set(key, 0);
    for (let i = 0; i < text.length; i++) data[key.length + 1 + i] = text.charCodeAt(i);
    return { type: 'tEXt', data };
  }
  const utf8 = new TextEncoder().encode(text);
  // keyword, 0, compression flag 0, compression method 0, empty language tag, 0, empty translated keyword, 0, text
  const data = new Uint8Array(key.length + 5 + utf8.length);
  data.set(key, 0);
  data.set(utf8, key.length + 5);
  return { type: 'iTXt', data };
}

/**
 * Writes a PNG. `samples` holds `channels` bytes a pixel, rows top to bottom. The same arguments give the same bytes.
 */
export function encodePng(
  width: number,
  height: number,
  samples: Uint8Array | Uint8ClampedArray,
  options: PngOptions = {},
): Uint8Array {
  const channels = options.channels ?? 3;
  if (channels !== 3 && channels !== 4) throw new Error('a PNG is written with 3 or 4 samples a pixel');
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 0x7fffffff || height > 0x7fffffff) {
    throw new Error('a picture is at least 1 by 1 pixels');
  }
  if (samples.length !== width * height * channels) throw new Error('pixel buffer does not match the picture size');
  const texts = (options.text ?? []).map(textChunk);

  const row = width * channels;
  const line = 1 + row;
  const raw = line * height;
  const blocks = Math.ceil(raw / BLOCK);
  const zlib = 2 + raw + 5 * blocks + 4;
  const textBytes = texts.reduce((sum, chunk) => sum + 12 + chunk.data.length, 0);
  const out = new Uint8Array(8 + 25 + textBytes + 12 + zlib + 12);
  const view = new DataView(out.buffer);
  let p = 0;
  out.set(SIGNATURE, p);
  p += 8;

  const chunk = (type: string, length: number, fill: (at: number) => void): void => {
    view.setUint32(p, length);
    for (let i = 0; i < 4; i++) out[p + 4 + i] = type.charCodeAt(i);
    fill(p + 8);
    view.setUint32(p + 8 + length, crc32(out, p + 4, p + 8 + length));
    p += 12 + length;
  };

  chunk('IHDR', 13, (at) => {
    view.setUint32(at, width);
    view.setUint32(at + 4, height);
    // 8 bits, colour type 2 (RGB) or 6 (RGB with alpha), deflate, filter 0, no interlace
    out.set([8, channels === 4 ? 6 : 2, 0, 0, 0], at + 8);
  });

  for (const text of texts) chunk(text.type, text.data.length, (at) => out.set(text.data, at));

  chunk('IDAT', zlib, (at) => {
    out[at] = 0x78; // deflate, 32K window
    out[at + 1] = 0x01; // no preset dictionary, check bits
    let q = at + 2;
    let a = 1;
    let b = 0;
    let left = 0; // bytes left in the current stored block
    let sent = 0;
    const put = (byte: number): void => {
      if (left === 0) {
        left = Math.min(BLOCK, raw - sent);
        out[q++] = sent + left === raw ? 1 : 0; // final block flag, stored type
        out[q++] = left & 0xff;
        out[q++] = left >> 8;
        out[q++] = ~left & 0xff;
        out[q++] = (~left >> 8) & 0xff;
      }
      out[q++] = byte;
      left--;
      sent++;
      a += byte;
      if (a >= 65521) a -= 65521;
      b += a;
      if (b >= 65521) b -= 65521;
    };
    for (let y = 0; y < height; y++) {
      put(0); // filter type 0: none
      const start = y * row;
      for (let i = 0; i < row; i++) put(samples[start + i]!);
    }
    view.setUint32(q, ((b << 16) | a) >>> 0); // Adler-32 of the unpacked data
  });

  chunk('IEND', 0, () => {});
  return out;
}

/**
 * Writes decoded pixels (RGBA, as the contract hands them over). A picture with no transparent pixel is written as
 * RGB; one with any alpha below 255 keeps its alpha. Decided by the pixels alone.
 */
export function encodeRaster(raster: Raster, text: readonly PngText[] = []): Uint8Array {
  const { width, height, data } = raster;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new Error('a picture is at least 1 by 1 pixels');
  }
  if (data.length !== width * height * 4) throw new Error('pixel buffer does not match the picture size');
  let opaque = true;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] !== 255) {
      opaque = false;
      break;
    }
  }
  if (!opaque) return encodePng(width, height, data, { channels: 4, text });
  const rgb = new Uint8Array(width * height * 3);
  for (let from = 0, to = 0; from < data.length; from += 4, to += 3) {
    rgb[to] = data[from]!;
    rgb[to + 1] = data[from + 1]!;
    rgb[to + 2] = data[from + 2]!;
  }
  return encodePng(width, height, rgb, { channels: 3, text });
}

/**
 * The text fields of a PNG, in file order: every tEXt chunk and every uncompressed iTXt chunk whose checksum holds.
 * Bytes that are not a PNG, or a file cut short, give the fields read up to that point; it never throws.
 */
export function pngText(bytes: Uint8Array): PngText[] {
  const found: PngText[] = [];
  if (bytes.length < 8 || SIGNATURE.some((byte, i) => bytes[i] !== byte)) return found;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let p = 8;
  while (p + 12 <= bytes.length) {
    const length = view.getUint32(p);
    const end = p + 12 + length;
    if (end > bytes.length) break;
    const type = String.fromCharCode(bytes[p + 4]!, bytes[p + 5]!, bytes[p + 6]!, bytes[p + 7]!);
    if (type === 'IEND') break;
    if ((type === 'tEXt' || type === 'iTXt') && view.getUint32(p + 8 + length) === crc32(bytes, p + 4, p + 8 + length)) {
      const data = bytes.subarray(p + 8, p + 8 + length);
      const zero = data.indexOf(0);
      if (zero >= 1 && zero <= 79) {
        const keyword = String.fromCharCode(...data.subarray(0, zero));
        if (type === 'tEXt') {
          let text = '';
          for (let i = zero + 1; i < data.length; i++) text += String.fromCharCode(data[i]!);
          found.push({ keyword, text });
        } else if (data[zero + 1] === 0) {
          const language = data.indexOf(0, zero + 3);
          const translated = language < 0 ? -1 : data.indexOf(0, language + 1);
          if (translated >= 0) found.push({ keyword, text: new TextDecoder().decode(data.subarray(translated + 1)) });
        }
      }
    }
    p = end;
  }
  return found;
}
