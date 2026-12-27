// The fixed PNG writer of the core (src/core/png.ts): RGB and RGBA, text fields, the same input giving the same bytes.
// Every file written here is unpacked again by Node's own zlib, which shares no code with the writer. Nothing is random.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { crc32 as zcrc32, inflateSync } from 'node:zlib';
import { crc32, encodePng, encodeRaster, pngText } from '../src/core/png.ts';
import type { Raster } from '../src/core/types.ts';

interface Unpacked {
  width: number;
  height: number;
  colourType: number;
  types: string[];
  samples: Uint8Array;
}

function unpng(png: Uint8Array): Unpacked {
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let p = 8;
  let width = 0;
  let height = 0;
  let colourType = -1;
  const idat: Uint8Array[] = [];
  const types: string[] = [];
  while (p < png.length) {
    const length = view.getUint32(p);
    const type = String.fromCharCode(...png.subarray(p + 4, p + 8));
    assert.equal(view.getUint32(p + 8 + length), zcrc32(png.subarray(p + 4, p + 8 + length)), `crc of ${type}`);
    if (type === 'IHDR') {
      width = view.getUint32(p + 8);
      height = view.getUint32(p + 12);
      assert.equal(png[p + 16], 8, 'bit depth');
      colourType = png[p + 17]!;
      assert.deepEqual([...png.subarray(p + 18, p + 21)], [0, 0, 0]);
    }
    if (type === 'IDAT') idat.push(png.subarray(p + 8, p + 8 + length));
    types.push(type);
    p += 12 + length;
  }
  assert.equal(p, png.length, 'no byte after the last chunk');
  const channels = colourType === 6 ? 4 : 3;
  const raw = inflateSync(Buffer.concat(idat));
  const line = 1 + width * channels;
  assert.equal(raw.length, height * line);
  const samples = new Uint8Array(width * height * channels);
  for (let y = 0; y < height; y++) {
    assert.equal(raw[y * line], 0, 'filter type none');
    samples.set(raw.subarray(y * line + 1, (y + 1) * line), y * width * channels);
  }
  return { width, height, colourType, types, samples };
}

const pattern = (length: number, step: number): Uint8Array => Uint8Array.from({ length }, (_, i) => (i * step + (i >> 8)) & 0xff);

test('PNG: RGB without text is header, pixels, end, and unpacks to the same pixels', () => {
  const rgb = pattern(5 * 4 * 3, 37);
  const png = encodePng(5, 4, rgb);
  const back = unpng(png);
  assert.deepEqual(back.types, ['IHDR', 'IDAT', 'IEND']);
  assert.equal(back.colourType, 2);
  assert.deepEqual([back.width, back.height], [5, 4]);
  assert.deepEqual([...back.samples], [...rgb]);
  assert.deepEqual(pngText(png), []);
  assert.equal(crc32(rgb), zcrc32(rgb));
});

test('PNG: RGBA keeps its alpha, also across more than one stored block', () => {
  const rgba = pattern(200 * 100 * 4, 7);
  const png = encodePng(200, 100, rgba, { channels: 4 });
  const back = unpng(png);
  assert.equal(back.colourType, 6);
  assert.deepEqual(back.samples, rgba);
  const raw = 100 * (1 + 200 * 4);
  assert.equal(png.length, 8 + 25 + 12 + (2 + raw + 5 * Math.ceil(raw / 65535) + 4) + 12);
});

test('PNG: text fields sit between the header and the pixels, in the order given, and read back', () => {
  const rgb = pattern(2 * 2 * 3, 11);
  const text = [
    { keyword: 'Software', text: 'fishifry' },
    { keyword: 'Description', text: 'line one\nline two' },
    { keyword: 'Comment', text: 'größer; 写真; \u{1f41f}' },
    { keyword: 'Empty', text: '' },
  ];
  const png = encodePng(2, 2, rgb, { text });
  const back = unpng(png);
  // ASCII text is a tEXt chunk; anything else is an iTXt chunk in UTF-8.
  assert.deepEqual(back.types, ['IHDR', 'tEXt', 'tEXt', 'iTXt', 'tEXt', 'IDAT', 'IEND']);
  assert.deepEqual([...back.samples], [...rgb]);
  assert.deepEqual(pngText(png), text);
  // The first field as the PNG specification lays it out: keyword, a zero byte, the text.
  const at = 8 + 25;
  assert.equal(new DataView(png.buffer).getUint32(at), 'Software'.length + 1 + 'fishifry'.length);
  assert.equal(Buffer.from(png.subarray(at + 4, at + 8 + 17)).toString('latin1'), 'tEXtSoftware\u0000fishifry');
});

test('PNG: the same pixels and text give the same bytes; a different text gives different bytes and the same pixels', () => {
  const rgb = pattern(7 * 3 * 3, 5);
  const text = [{ keyword: 'Description', text: 'made by a fixed method' }];
  const a = encodePng(7, 3, rgb, { text });
  const b = encodePng(7, 3, Uint8Array.from(rgb), { text: [{ ...text[0]! }] });
  assert.deepEqual(a, b);
  const other = encodePng(7, 3, rgb, { text: [{ keyword: 'Description', text: 'made by another' }] });
  assert.notDeepEqual(a, other);
  assert.deepEqual(unpng(other).samples, unpng(a).samples);
});

test('PNG: decoded pixels are written as RGB when no pixel is transparent, as RGBA when one is', () => {
  const opaque: Raster = { width: 2, height: 1, data: Uint8ClampedArray.from([1, 2, 3, 255, 4, 5, 6, 255]) };
  const a = unpng(encodeRaster(opaque));
  assert.equal(a.colourType, 2);
  assert.deepEqual([...a.samples], [1, 2, 3, 4, 5, 6]);
  // The same file as the RGB writer makes from the same pixels.
  assert.deepEqual(encodeRaster(opaque), encodePng(2, 1, Uint8Array.from([1, 2, 3, 4, 5, 6])));

  const clear: Raster = { width: 2, height: 1, data: Uint8ClampedArray.from([1, 2, 3, 255, 4, 5, 6, 254]) };
  const b = unpng(encodeRaster(clear, [{ keyword: 'Software', text: 'fishifry' }]));
  assert.equal(b.colourType, 6);
  assert.deepEqual([...b.samples], [1, 2, 3, 255, 4, 5, 6, 254]);
  assert.deepEqual(b.types, ['IHDR', 'tEXt', 'IDAT', 'IEND']);
});

test('PNG: what cannot be written is refused in words', () => {
  const rgb = pattern(2 * 2 * 3, 3);
  assert.throws(() => encodePng(2, 2, rgb.subarray(1)), /does not match/);
  assert.throws(() => encodePng(2, 2, rgb, { channels: 4 }), /does not match/);
  assert.throws(() => encodePng(0, 2, new Uint8Array(0)), /at least 1 by 1/);
  assert.throws(() => encodePng(1.5, 2, rgb), /at least 1 by 1/);
  assert.throws(() => encodePng(2, 2, rgb, { channels: 2 as unknown as 3 }), /3 or 4 samples/);
  assert.throws(() => encodeRaster({ width: 2, height: 2, data: new Uint8ClampedArray(12) }), /does not match/);
  assert.throws(() => encodeRaster({ width: 0, height: 0, data: new Uint8ClampedArray(0) }), /at least 1 by 1/);
  for (const keyword of ['', 'x'.repeat(80), ' Software', 'Software ', 'So  ft', 'Sö', 'a\nb']) {
    assert.throws(() => encodePng(2, 2, rgb, { text: [{ keyword, text: 't' }] }), /keyword/, JSON.stringify(keyword));
  }
  assert.throws(() => encodePng(2, 2, rgb, { text: [{ keyword: 'Comment', text: 'a\u0000b' }] }), /zero character/);
});

test('PNG: reading text never throws; a damaged field is left out and a cut file gives what came before the cut', () => {
  assert.deepEqual(pngText(new Uint8Array(0)), []);
  assert.deepEqual(pngText(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8])), []);
  const rgb = pattern(2 * 2 * 3, 3);
  const text = [{ keyword: 'Software', text: 'fishifry' }, { keyword: 'Description', text: 'second' }];
  const png = encodePng(2, 2, rgb, { text });
  assert.deepEqual(pngText(png), text);
  // One byte of the first field changed: its checksum fails, so it is not read; the second still is.
  const damaged = Uint8Array.from(png);
  damaged[8 + 25 + 8 + 10] = damaged[8 + 25 + 8 + 10]! ^ 1;
  assert.deepEqual(pngText(damaged), [text[1]]);
  // Cut inside the second field.
  const first = 12 + 'Software'.length + 1 + 'fishifry'.length;
  assert.deepEqual(pngText(png.subarray(0, 8 + 25 + first + 10)), [text[0]]);
  // A view into a larger buffer reads the same.
  const padded = new Uint8Array(png.length + 9);
  padded.set(png, 5);
  assert.deepEqual(pngText(padded.subarray(5, 5 + png.length)), text);
});
