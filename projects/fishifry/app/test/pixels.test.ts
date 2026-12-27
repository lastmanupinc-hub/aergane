// `input.pixels` as the platform sets it (src/platform/pixels.ts), with a web view made in the test: it decodes the
// PNG files of the core's own writer with Node's zlib, and its canvas keeps what is drawn on it. What the real
// engine does with real files is checked in a browser by test/e2e/pixels.mjs. Nothing is random.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inflateSync } from 'node:zlib';
import { fromBytes } from '../src/core/input.ts';
import { encodeRaster } from '../src/core/png.ts';
import type { MediaInput, Raster } from '../src/core/types.ts';
import { CONTEXT, DECODE, LIMITS, pixelsOf, probePattern, readbackFault, webView, withPixels } from '../src/platform/pixels.ts';
import type { Bitmap, Canvas, Context2D, Limits, Pixels, WebView } from '../src/platform/pixels.ts';
import { NOT_MEDIA, PLAIN_MP4 } from './e2e/fixtures.ts';

// ---------- a web view made here ----------

/** Unpacks a PNG of the core's writer (8 bits, RGB or RGBA, filter none) to RGBA. */
function unpng(png: Uint8Array): Raster {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let p = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  const idat: Uint8Array[] = [];
  while (p + 12 <= png.length) {
    const length = view.getUint32(p);
    const type = String.fromCharCode(...png.subarray(p + 4, p + 8));
    if (type === 'IHDR') {
      width = view.getUint32(p + 8);
      height = view.getUint32(p + 12);
      channels = png[p + 17] === 6 ? 4 : 3;
    }
    if (type === 'IDAT') idat.push(png.subarray(p + 8, p + 8 + length));
    p += 12 + length;
  }
  if (p !== png.length || idat.length === 0) throw new Error('The source image could not be decoded.');
  const raw = inflateSync(Buffer.concat(idat));
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const from = y * (1 + width * channels) + 1 + x * channels;
      const to = (y * width + x) * 4;
      data[to] = raw[from] as number;
      data[to + 1] = raw[from + 1] as number;
      data[to + 2] = raw[from + 2] as number;
      data[to + 3] = channels === 4 ? (raw[from + 3] as number) : 255;
    }
  }
  return { width, height, data };
}

interface Seen {
  decoded: { type: string; size: number; options: unknown }[];
  contexts: unknown[];
  closed: number;
  canvases: Canvas[];
}

interface Faults {
  /** The canvas changes one sample of what is read back. */
  alters?: boolean;
  /** The canvas gives no context. */
  noContext?: boolean;
  /** The canvas does not take the size it is given. */
  clamps?: number;
  /** The decoded picture claims this size, whatever the file says. */
  claims?: { width: number; height: number };
}

function madeView(faults: Faults = {}): { view: WebView; seen: Seen } {
  const seen: Seen = { decoded: [], contexts: [], closed: 0, canvases: [] };
  const rasters = new WeakMap<Bitmap, Raster>();
  const view: WebView = {
    async createImageBitmap(blob, options) {
      seen.decoded.push({ type: blob.type, size: blob.size, options });
      const raster = unpng(new Uint8Array(await blob.arrayBuffer()));
      const bitmap: Bitmap = { width: faults.claims?.width ?? raster.width, height: faults.claims?.height ?? raster.height, close: () => void (seen.closed += 1) };
      rasters.set(bitmap, raster);
      return bitmap;
    },
    createCanvas() {
      let width = 300;
      let height = 150;
      let kept = new Uint8ClampedArray(0);
      const context: Context2D = {
        drawImage(image, x, y) {
          assert.deepEqual([x, y], [0, 0]);
          const raster = rasters.get(image);
          assert.ok(raster, 'only a decoded picture is drawn');
          assert.deepEqual([width, height], [raster.width, raster.height], 'the canvas has the size of the picture');
          kept = raster.data.slice();
        },
        createImageData: (w, h): Pixels => ({ data: new Uint8ClampedArray(w * h * 4) }),
        putImageData(pixels, x, y) {
          assert.deepEqual([x, y], [0, 0]);
          kept = pixels.data.slice();
        },
        getImageData(x, y, w, h): Pixels {
          assert.deepEqual([x, y, w, h], [0, 0, width, height]);
          const data = kept.slice();
          if (faults.alters) data[41] = (data[41] as number) ^ 1;
          return { data };
        },
      };
      const canvas: Canvas = {
        get width() {
          return width;
        },
        set width(value: number) {
          width = faults.clamps === undefined ? value : Math.min(value, faults.clamps);
        },
        get height() {
          return height;
        },
        set height(value: number) {
          height = value;
        },
        getContext(kind, options) {
          assert.equal(kind, '2d');
          seen.contexts.push(options);
          return faults.noContext ? null : context;
        },
      };
      seen.canvases.push(canvas);
      return canvas;
    },
  };
  return { view, seen };
}

/** A fixed picture: every pixel differs, and when `alpha` is set the alpha differs too. */
function picture(width: number, height: number, alpha = false): Raster {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    data[i * 4] = (i * 7) & 0xff;
    data[i * 4 + 1] = (i * 13 + 5) & 0xff;
    data[i * 4 + 2] = (i * 29 + 11) & 0xff;
    data[i * 4 + 3] = alpha ? (i * 3) & 0xff : 255;
  }
  return { width, height, data };
}

async function refusalOf(pixels: (() => Promise<Raster>) | undefined): Promise<{ code: unknown; message: string }> {
  assert.ok(pixels);
  try {
    await pixels();
  } catch (error) {
    assert.ok(error instanceof Error);
    return { code: (error as { code?: unknown }).code, message: error.message };
  }
  throw new Error('pixels() gave a raster');
}

// ---------- the tests ----------

test('in Node there is no web view, and an input is left without pixels', () => {
  assert.equal(webView(), undefined);
  assert.equal(webView({ createImageBitmap: () => undefined }), undefined);
  const input = fromBytes('a.png', encodeRaster(picture(3, 2)));
  assert.equal(withPixels(input, undefined), input);
  assert.equal(input.pixels, undefined);
});

test('a page with a decoder and a document is a web view: both are used as the engine offers them', async () => {
  const asked: unknown[] = [];
  const canvas = {};
  const scope = {
    createImageBitmap(this: unknown, blob: Blob, options: unknown) {
      assert.equal(this, scope);
      asked.push(blob, options);
      return Promise.resolve({ width: 1, height: 1, close() {} });
    },
    document: { createElement: (tag: string) => (asked.push(tag), canvas) },
  };
  const view = webView(scope);
  assert.ok(view);
  const blob = new Blob([]);
  await view.createImageBitmap(blob, DECODE);
  assert.equal(view.createCanvas(), canvas);
  assert.deepEqual(asked, [blob, DECODE, 'canvas']);
});

test('how the engine is asked is fixed: upright, not premultiplied, in sRGB, read back from memory', () => {
  assert.deepEqual(DECODE, { imageOrientation: 'from-image', premultiplyAlpha: 'none', colorSpaceConversion: 'default' });
  assert.deepEqual(CONTEXT, { alpha: true, colorSpace: 'srgb', willReadFrequently: true });
  assert.deepEqual(LIMITS, { maxBytes: 134_217_728, maxPixels: 4096 * 4096, piece: 4_194_304 });
});

test('a picture comes back as the raster it was written from, opaque or not', async () => {
  for (const alpha of [false, true]) {
    const raster = picture(7, 5, alpha);
    const png = encodeRaster(raster);
    const { view, seen } = madeView();
    const input = withPixels(fromBytes('a.png', png), view);
    assert.ok(input.pixels);
    assert.equal(seen.decoded.length, 0, 'nothing is decoded until a way asks');
    const got = await input.pixels();
    assert.deepEqual([got.width, got.height], [7, 5]);
    assert.ok(got.data instanceof Uint8ClampedArray);
    assert.deepEqual(got.data, raster.data);
    assert.deepEqual(seen.decoded, [{ type: 'image/png', size: png.length, options: DECODE }]);
    assert.deepEqual(seen.contexts, [CONTEXT, CONTEXT], 'one canvas for the readback check, one for the picture');
    assert.equal(seen.closed, 1, 'the decoded picture is closed');
    assert.deepEqual(seen.canvases.map((canvas) => [canvas.width, canvas.height]), [[0, 0], [0, 0]], 'no canvas is kept');
  }
});

test('an input is decoded once: every call gives the same raster, and the same file gives the same pixels again', async () => {
  const png = encodeRaster(picture(6, 4));
  const { view, seen } = madeView();
  const input = withPixels(fromBytes('a.png', png), view);
  const [first, second] = await Promise.all([input.pixels?.(), input.pixels?.()]);
  assert.ok(first);
  assert.equal(second, first);
  assert.equal(await input.pixels?.(), first);
  assert.equal(seen.decoded.length, 1);

  const again = await withPixels(fromBytes('b.png', png.slice()), view).pixels?.();
  assert.ok(again);
  assert.notEqual(again, first);
  assert.deepEqual(again, first);
  assert.equal(seen.contexts.length, 3, 'the readback check ran once for this web view');
});

test('the file is read through the input, a piece at a time, and a reused buffer does no harm', async () => {
  const raster = picture(9, 9);
  const png = encodeRaster(raster);
  const reads: [number, number][] = [];
  const shared = new Uint8Array(64);
  const input: MediaInput = {
    name: 'a.png',
    size: png.length,
    async read(offset, length) {
      reads.push([offset, length]);
      const part = png.subarray(offset, offset + length);
      shared.set(part);
      return shared.subarray(0, part.length);
    },
  };
  const limits: Limits = { ...LIMITS, piece: 64 };
  const got = await withPixels(input, madeView().view, limits).pixels?.();
  assert.deepEqual(got?.data, raster.data);
  assert.deepEqual(reads.slice(0, 2), [[0, 64], [64, 64]]);
  assert.equal(reads.length, Math.ceil(png.length / 64));
  assert.deepEqual(reads.at(-1), [64 * (reads.length - 1), png.length - 64 * (reads.length - 1)]);
});

test('pixels stay bound to the input they were set on when the input is copied', async () => {
  const raster = picture(4, 4);
  const input = withPixels(fromBytes('a.png', encodeRaster(raster)), madeView().view);
  const copy: MediaInput = { ...input, read: async () => new Uint8Array(0), size: 0 };
  assert.deepEqual((await copy.pixels?.())?.data, raster.data);
});

test('what is not a picture is refused as UNDECODABLE and never reaches the decoder', async () => {
  for (const [name, bytes, said] of [
    ['notes.txt', NOT_MEDIA, /not a picture/],
    ['clip.mp4', PLAIN_MP4, /is a video \(mp4\)/],
    ['empty.png', new Uint8Array(0), /not a picture \(the file is empty\)/],
  ] as const) {
    const { view, seen } = madeView();
    const refused = await refusalOf(withPixels(fromBytes(name, bytes), view).pixels);
    assert.equal(refused.code, 'UNDECODABLE', name);
    assert.match(refused.message, said);
    assert.equal(seen.decoded.length, 0);
  }
});

test('a picture the engine cannot decode is refused as UNDECODABLE, in the engine\'s words, the same at every call', async () => {
  const png = encodeRaster(picture(5, 5)).subarray(0, 40);
  const { view, seen } = madeView();
  const input = withPixels(fromBytes('cut.png', png), view);
  const refused = await refusalOf(input.pixels);
  assert.equal(refused.code, 'UNDECODABLE');
  assert.equal(refused.message, "this device's engine cannot decode the file as a picture (image/png: The source image could not be decoded.)");
  assert.deepEqual(await refusalOf(input.pixels), refused);
  assert.equal(seen.decoded.length, 1);
});

test('more bytes or more pixels than the limits is TOO_LARGE, and the limit is named', async () => {
  const png = encodeRaster(picture(8, 8));
  let reads = 0;
  const counted: MediaInput = { name: 'a.png', size: png.length, read: async (offset, length) => (reads += 1, png.subarray(offset, offset + length)) };
  const bytes = await refusalOf(withPixels(counted, madeView().view, { ...LIMITS, maxBytes: png.length - 1 }).pixels);
  assert.equal(bytes.code, 'TOO_LARGE');
  assert.equal(bytes.message, `the file is ${png.length} bytes; this build decodes a picture file of up to ${png.length - 1} bytes`);
  assert.equal(reads, 0, 'a file over the limit is not read');

  const { view, seen } = madeView();
  const pixels = await refusalOf(withPixels(fromBytes('a.png', png), view, { ...LIMITS, maxPixels: 63 }).pixels);
  assert.equal(pixels.code, 'TOO_LARGE');
  assert.equal(pixels.message, 'the picture is 8 x 8 (64 pixels); this build decodes up to 63 pixels');
  assert.equal(seen.closed, 1, 'the decoded picture is closed all the same');
  assert.equal(seen.contexts.length, 1, 'no canvas is made for it');

  const exact = await withPixels(fromBytes('a.png', png), madeView().view, { ...LIMITS, maxBytes: png.length, maxPixels: 64 }).pixels?.();
  assert.equal(exact?.data.length, 256);
});

test('a file that cannot be read whole is UNREADABLE', async () => {
  const png = encodeRaster(picture(8, 8));
  const cases: [string, MediaInput['read'], RegExp][] = [
    ['throws', async () => Promise.reject(new Error('the device said no')), /could not be read \(the device said no\)/],
    ['ends early', async (offset, length) => (offset === 0 ? png.subarray(0, Math.min(length, 10)) : new Uint8Array(0)), /reading at byte 10 gave 0 bytes/],
    ['gives too much', async () => new Uint8Array(png.length + 1), /reading at byte 0 gave \d+ bytes/],
    ['gives no bytes', async () => 'text' as unknown as Uint8Array, /reading at byte 0 gave no bytes/],
  ];
  for (const [name, read, said] of cases) {
    const { view, seen } = madeView();
    const unread: MediaInput = { name: 'a.png', size: png.length, read };
    const refused = await refusalOf(withPixels(unread, view).pixels);
    assert.equal(refused.code, 'UNREADABLE', name);
    assert.match(refused.message, said, name);
    assert.equal(seen.decoded.length, 0, name);
  }
  const noLength = await refusalOf(pixelsOf({ size: Number.NaN, read: async () => png }, madeView().view));
  assert.equal(noLength.code, 'UNREADABLE');
});

test('an engine that does not hand pixels back as they are is NO_READBACK, and the file is not even read', async () => {
  const png = encodeRaster(picture(8, 8));
  for (const [faults, said] of [
    [{ alters: true }, /sample 41 of a fixed pattern was written as 245 and read back as 244/],
    [{ noContext: true }, /gave no canvas to read pixels back from/],
    [{ clamps: 8 }, /gave a canvas of 8 x 16 for a picture of 16 x 16/],
  ] as const) {
    const { view, seen } = madeView(faults);
    let reads = 0;
    const input: MediaInput = { name: 'a.png', size: png.length, read: async (offset, length) => (reads += 1, png.subarray(offset, offset + length)) };
    const refused = await refusalOf(withPixels(input, view).pixels);
    assert.equal(refused.code, 'NO_READBACK');
    assert.match(refused.message, said);
    assert.match(refused.message, /nothing is measured/);
    assert.equal(reads, 0);
    assert.equal(seen.decoded.length, 0);
    assert.ok(readbackFault(view));
  }
  assert.equal(readbackFault(madeView().view), undefined);
});

test('a decoded picture the canvas cannot hold is refused, and the decoded picture is closed', async () => {
  const png = encodeRaster(picture(8, 8));
  const wide = madeView({ claims: { width: 0, height: 8 } });
  assert.equal((await refusalOf(withPixels(fromBytes('a.png', png), wide.view).pixels)).code, 'UNDECODABLE');
  assert.equal(wide.seen.closed, 1);
});

test('the readback pattern is fixed, fully opaque, and holds every value of a sample', () => {
  const pattern = probePattern();
  assert.equal(pattern.length, 16 * 16 * 4);
  assert.deepEqual(probePattern(), pattern);
  const reds = new Set<number>();
  for (let i = 0; i < pattern.length; i += 4) {
    reds.add(pattern[i] as number);
    assert.equal(pattern[i + 3], 255);
  }
  assert.equal(reds.size, 256);
});
