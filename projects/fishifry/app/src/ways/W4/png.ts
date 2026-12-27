// A PNG writer for 8-bit RGB. The pixel data is kept in stored (uncompressed) deflate blocks,
// so the same pixels always give the same file bytes and no compressor's choices enter the output.

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const BLOCK = 65535;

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

export function encodePng(width: number, height: number, rgb: Uint8Array): Uint8Array {
  if (rgb.length !== width * height * 3) throw new Error('pixel buffer does not match the picture size');
  const line = 1 + width * 3;
  const raw = line * height;
  const blocks = Math.ceil(raw / BLOCK);
  const zlib = 2 + raw + 5 * blocks + 4;
  const out = new Uint8Array(8 + 25 + 12 + zlib + 12);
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
    out.set([8, 2, 0, 0, 0], at + 8); // 8 bits, colour type 2 (RGB), deflate, filter 0, no interlace
  });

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
      const start = y * width * 3;
      for (let i = 0; i < width * 3; i++) put(rgb[start + i]!);
    }
    view.setUint32(q, ((b << 16) | a) >>> 0); // Adler-32 of the unpacked data
  });

  chunk('IEND', 0, () => {});
  return out;
}
