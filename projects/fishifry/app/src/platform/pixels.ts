// The decoded picture for a way that measures pixels (F-0010). The web view decodes; this module sets
// `input.pixels`. Nothing here leaves the device and nothing here is drawn on the page.
//
// One path for every source (a chosen file, a file of a set, a library pick, a capture): the bytes are read through
// the input's own `read`, the engine decodes them (`createImageBitmap`), and the pixels are read back from a canvas
// that is never attached to the page.
//
// What the raster is: the picture as the person sees it. Upright (the file's orientation tag is applied), in sRGB
// (the file's colour profile is applied), RGBA, 8 bits a sample, not premultiplied, rows top to bottom.
//
// What "the same file gives the same raster" holds for: the same engine. The decoder is the engine's own, and two
// engines may round a JPEG differently by a level. Where a pixel is not fully opaque, the canvas keeps its colour
// multiplied by alpha, so the colour read back is rounded; alpha itself and every fully opaque pixel are exact.
// From the raster on, everything is fishifry's own fixed arithmetic.

import { HEAD_LENGTH, detect } from '../core/signature.ts';
import type { MediaInput, PixelsRefusal, Raster } from '../core/types.ts';

export interface Limits {
  /** The largest file read into the decoder. */
  maxBytes: number;
  /** The largest picture decoded, in pixels (width times height). */
  maxPixels: number;
  /** How much is asked of `read` at a time. */
  piece: number;
}

/**
 * 128 MiB of file (what W1 hands over in memory at most); 16,777,216 pixels (4096 x 4096: 64 MiB of RGBA, held
 * once and shared by the ways); 4 MiB a read.
 */
export const LIMITS: Limits = { maxBytes: 128 * 1024 * 1024, maxPixels: 16_777_216, piece: 4 * 1024 * 1024 };

/** How the engine is asked to decode. Fixed: the raster never depends on a default that differs between engines. */
export const DECODE = { imageOrientation: 'from-image', premultiplyAlpha: 'none', colorSpaceConversion: 'default' } as const;
/** How the canvas is asked for: read back from memory, not from a graphics card; sRGB. */
export const CONTEXT = { alpha: true, colorSpace: 'srgb', willReadFrequently: true } as const;

export interface Bitmap {
  width: number;
  height: number;
  close(): void;
}

export interface Pixels {
  data: Uint8ClampedArray;
}

/** The part of a 2D canvas context this module uses. */
export interface Context2D {
  drawImage(image: Bitmap, x: number, y: number): void;
  getImageData(x: number, y: number, width: number, height: number): Pixels;
  createImageData(width: number, height: number): Pixels;
  putImageData(pixels: Pixels, x: number, y: number): void;
}

export interface Canvas {
  width: number;
  height: number;
  getContext(kind: '2d', options: typeof CONTEXT): Context2D | null;
}

/** The part of a web view this module uses. A test makes its own. */
export interface WebView {
  createImageBitmap(blob: Blob, options: typeof DECODE): Promise<Bitmap>;
  /** A new canvas that is not attached to the page. */
  createCanvas(): Canvas;
}

/** The web view the page runs in, or undefined where there is none to decode with (Node). */
export function webView(scope: unknown = globalThis): WebView | undefined {
  const page = scope as {
    createImageBitmap?: (blob: Blob, options: typeof DECODE) => Promise<Bitmap>;
    document?: { createElement?: (tag: string) => unknown };
  };
  const decode = page.createImageBitmap;
  const doc = page.document;
  if (typeof decode !== 'function' || typeof doc?.createElement !== 'function') return undefined;
  return {
    createImageBitmap: (blob, options) => decode.call(scope, blob, options),
    createCanvas: () => doc.createElement?.('canvas') as Canvas,
  };
}

export type PixelsError = Error & { code: PixelsRefusal };

function refusal(code: PixelsRefusal, message: string): PixelsError {
  return Object.assign(new Error(message), { code });
}

function words(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const REFUSALS: readonly string[] = ['UNREADABLE', 'UNDECODABLE', 'TOO_LARGE', 'NO_READBACK'] satisfies readonly PixelsRefusal[];

function isRefusal(error: unknown): error is PixelsError {
  const code = error instanceof Error ? (error as { code?: unknown }).code : undefined;
  return typeof code === 'string' && REFUSALS.includes(code);
}

// ---------- does the canvas hand pixels back as they are ----------

const PROBE_SIDE = 16;

/** A fixed, fully opaque pattern: every value of a sample occurs in it. */
export function probePattern(): Uint8ClampedArray {
  const data = new Uint8ClampedArray(PROBE_SIDE * PROBE_SIDE * 4);
  for (let i = 0; i < PROBE_SIDE * PROBE_SIDE; i += 1) {
    data[i * 4] = i;
    data[i * 4 + 1] = 255 - i;
    data[i * 4 + 2] = (i * 37 + 101) & 0xff;
    data[i * 4 + 3] = 255;
  }
  return data;
}

function surface(view: WebView, width: number, height: number): { canvas: Canvas; on: Context2D } {
  const canvas = view.createCanvas();
  canvas.width = width;
  canvas.height = height;
  if (canvas.width !== width || canvas.height !== height) {
    throw refusal('NO_READBACK', `the engine gave a canvas of ${canvas.width} x ${canvas.height} for a picture of ${width} x ${height}`);
  }
  const made = canvas.getContext('2d', CONTEXT);
  if (made === null || made === undefined) throw refusal('NO_READBACK', 'the engine gave no canvas to read pixels back from');
  return { canvas, on: made };
}

/**
 * Writes the fixed pattern to a canvas and reads it back. An engine that alters what a page reads from a canvas
 * (some do, against fingerprinting) fails here, and no measurement is taken from it. It catches an engine that
 * alters this pattern; it is not a proof for every picture.
 */
export function readbackFault(view: WebView): string | undefined {
  try {
    const { canvas, on } = surface(view, PROBE_SIDE, PROBE_SIDE);
    const pattern = probePattern();
    const cell = on.createImageData(PROBE_SIDE, PROBE_SIDE);
    cell.data.set(pattern);
    on.putImageData(cell, 0, 0);
    const back = on.getImageData(0, 0, PROBE_SIDE, PROBE_SIDE).data;
    canvas.width = 0;
    canvas.height = 0;
    if (back.length !== pattern.length) return `a canvas of ${PROBE_SIDE} x ${PROBE_SIDE} was read back as ${back.length} samples`;
    for (let i = 0; i < pattern.length; i += 1) {
      if (back[i] !== pattern[i]) return `sample ${i} of a fixed pattern was written as ${pattern[i]} and read back as ${back[i]}`;
    }
    return undefined;
  } catch (error) {
    return words(error);
  }
}

const READBACK = new WeakMap<WebView, string | undefined>();

function checkedReadback(view: WebView): void {
  if (!READBACK.has(view)) READBACK.set(view, readbackFault(view));
  const fault = READBACK.get(view);
  if (fault !== undefined) {
    throw refusal('NO_READBACK', `this device's engine does not hand decoded pixels back as they are (${fault}), so nothing is measured from them`);
  }
}

// ---------- the file's bytes, as the engine wants them ----------

type Source = Pick<MediaInput, 'size' | 'read'>;

async function blobOf(source: Source, limits: Limits): Promise<Blob> {
  const size = source.size;
  if (!Number.isSafeInteger(size) || size < 0) throw refusal('UNREADABLE', 'the file states no length');
  if (size > limits.maxBytes) {
    throw refusal('TOO_LARGE', `the file is ${size} bytes; this build decodes a picture file of up to ${limits.maxBytes} bytes`);
  }
  const pieces: Uint8Array<ArrayBuffer>[] = [];
  let at = 0;
  try {
    while (at < size) {
      const got: unknown = await source.read(at, Math.min(limits.piece, size - at));
      if (!(got instanceof Uint8Array) || got.length === 0 || got.length > size - at) {
        throw new Error(`reading at byte ${at} gave ${got instanceof Uint8Array ? `${got.length} bytes` : 'no bytes'}`);
      }
      // A copy: the blob must not change when the source reuses its buffer.
      pieces.push(new Uint8Array(got));
      at += got.length;
    }
  } catch (error) {
    throw refusal('UNREADABLE', `the file could not be read (${words(error)})`);
  }
  const head = pieces.length === 0 ? new Uint8Array(0) : await new Blob(pieces).slice(0, HEAD_LENGTH).arrayBuffer().then((buffer) => new Uint8Array(buffer));
  const detection = detect(head);
  if (!detection.ok) throw refusal('UNDECODABLE', `the file is not a picture (${detection.reason})`);
  if (detection.container.kind !== 'picture') {
    throw refusal('UNDECODABLE', `the file is a ${detection.container.kind} (${detection.container.format}), and this build decodes pictures`);
  }
  return new Blob(pieces, { type: detection.container.mime });
}

// ---------- decoding ----------

async function decode(source: Source, view: WebView, limits: Limits): Promise<Raster> {
  checkedReadback(view);
  const blob = await blobOf(source, limits);

  let bitmap: Bitmap;
  try {
    bitmap = await view.createImageBitmap(blob, DECODE);
  } catch (error) {
    throw refusal('UNDECODABLE', `this device's engine cannot decode the file as a picture (${blob.type}: ${words(error)})`);
  }
  try {
    const { width, height } = bitmap;
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0) {
      throw refusal('UNDECODABLE', `the engine decoded a picture of ${width} x ${height}`);
    }
    if (width * height > limits.maxPixels) {
      throw refusal('TOO_LARGE', `the picture is ${width} x ${height} (${width * height} pixels); this build decodes up to ${limits.maxPixels} pixels`);
    }
    const { canvas, on } = surface(view, width, height);
    let data: Uint8ClampedArray;
    try {
      on.drawImage(bitmap, 0, 0);
      data = on.getImageData(0, 0, width, height).data;
    } catch (error) {
      throw isRefusal(error) ? error : refusal('NO_READBACK', `the engine did not hand the decoded picture back (${words(error)})`);
    } finally {
      // The canvas memory goes now, not when the engine next collects.
      canvas.width = 0;
      canvas.height = 0;
    }
    if (!(data instanceof Uint8ClampedArray) || data.length !== width * height * 4) {
      throw refusal('NO_READBACK', `a picture of ${width} x ${height} was read back as ${data?.length ?? 0} samples`);
    }
    return { width, height, data };
  } finally {
    bitmap.close();
  }
}

/**
 * The `pixels` of an input: decoded at the first call, then the same raster (or the same refusal) for every call.
 * A refusal is an Error with a `PixelsRefusal` code.
 */
export function pixelsOf(source: Source, view: WebView, limits: Limits = LIMITS): () => Promise<Raster> {
  const read: Source = { size: source.size, read: source.read.bind(source) };
  let decoded: Promise<Raster> | undefined;
  return () => {
    decoded ??= decode(read, view, limits).catch((error: unknown) => {
      throw isRefusal(error) ? error : refusal('UNDECODABLE', words(error));
    });
    return decoded;
  };
}

/**
 * Sets `input.pixels` and gives the input back. Where there is no web view to decode with, the input is given back
 * as it is. Nothing is read until a way asks.
 */
export function withPixels<T extends MediaInput>(input: T, view: WebView | undefined, limits: Limits = LIMITS): T {
  if (view !== undefined) input.pixels = pixelsOf(input, view, limits);
  return input;
}
