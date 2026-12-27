// W8's own arithmetic over rasters (F-0010: a way keeps its mathematics in pure functions over `Raster`).
//
// Everything here is built from + - * / and square root on 64-bit and 32-bit floats, floor and comparison. IEEE 754
// fixes each of those to one result, so every engine gives the same numbers. No Math.exp, Math.pow, Math.hypot or
// trigonometry (an engine may round those as it likes), no canvas scaling (the device's), no clock, no random draw.

import type { Raster } from '../../core/types.ts';

/** A rectangle in pixels: left and top inside, right and bottom outside. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const LN2_HI = 6.93147180369123816490e-1;
const LN2_LO = 1.90821492927058770002e-10;
const INV_LN2 = 1.44269504088896338700;

/** e to the power x, by fixed arithmetic: x = k ln 2 + r, a polynomial in r, then times 2 to the k. */
export function exp(x: number): number {
  if (x !== x) return x;
  if (x > 700) return Infinity;
  if (x < -700) return 0;
  const k = Math.floor(x * INV_LN2 + 0.5);
  const r = x - k * LN2_HI - k * LN2_LO;
  let p = 1;
  for (let n = 14; n >= 1; n--) p = 1 + (r * p) / n;
  let factor = 1;
  let base = k < 0 ? 0.5 : 2;
  for (let n = k < 0 ? -k : k; n > 0; n = Math.floor(n / 2)) {
    if (n % 2 === 1) factor *= base;
    base *= base;
  }
  return p * factor;
}

/** 1 / (1 + e^-x). */
export function sigmoid(x: number): number {
  return 1 / (1 + exp(-x));
}

const clampInt = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const toByte = (v: number): number => (v <= 0 ? 0 : v >= 255 ? 255 : Math.floor(v + 0.5));

/** The part of a raster inside a box, copied. */
export function crop(src: Raster, box: Box): Raster {
  const width = box.right - box.left;
  const height = box.bottom - box.top;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const from = ((box.top + y) * src.width + box.left) * 4;
    data.set(src.data.subarray(from, from + width * 4), y * width * 4);
  }
  return { width, height, data };
}

/** The cubic convolution kernel with parameter a. */
function cubic(x: number, a: number): number {
  const t = x < 0 ? -x : x;
  if (t < 1) return ((a + 2) * t - (a + 3)) * t * t + 1;
  if (t < 2) return (((t - 5) * t + 8) * t - 4) * a;
  return 0;
}

/** The tent kernel: weight 1 at the sample, falling to 0 one sample away. */
function tent(x: number): number {
  const t = x < 0 ? -x : x;
  return t < 1 ? 1 - t : 0;
}

/** Which kernel a resize weighs its samples with. */
export type Kernel = 'cubic' | 'linear';

interface Taps {
  first: Int32Array;
  count: Int32Array;
  weights: Float64Array;
  span: number;
}

/** For each output sample, which input samples it reads and with what weights (cubic with a = -0.5, or the tent; widened when shrinking). */
function taps(inSize: number, outSize: number, kernel: Kernel): Taps {
  const scale = inSize / outSize;
  const filterScale = scale > 1 ? scale : 1;
  const support = (kernel === 'linear' ? 1 : 2) * filterScale;
  const span = Math.ceil(support) * 2 + 1;
  const first = new Int32Array(outSize);
  const count = new Int32Array(outSize);
  const weights = new Float64Array(outSize * span);
  for (let i = 0; i < outSize; i++) {
    const center = (i + 0.5) * scale;
    const lo = clampInt(Math.floor(center - support + 0.5), 0, inSize);
    const hi = clampInt(Math.floor(center + support + 0.5), 0, inSize);
    let sum = 0;
    for (let x = lo; x < hi; x++) {
      const at = (x - center + 0.5) / filterScale;
      const w = kernel === 'linear' ? tent(at) : cubic(at, -0.5);
      weights[i * span + (x - lo)] = w;
      sum += w;
    }
    for (let x = lo; x < hi; x++) weights[i * span + (x - lo)]! /= sum;
    first[i] = lo;
    count[i] = hi - lo;
  }
  return { first, count, weights, span };
}

/**
 * A raster at another size: separable cubic convolution (a = -0.5), the kernel widened by the shrink factor so
 * shrinking averages instead of skipping. The scheme of the resize FALdetector's authors used (Pillow's BICUBIC),
 * written again here; rounded to 8 bits once, at the end. With kernel 'linear' the tent replaces the cubic (Pillow's
 * BILINEAR, which the generation detector's authors resized with).
 */
export function resize(src: Raster, width: number, height: number, kernel: Kernel = 'cubic'): Raster {
  if (width === src.width && height === src.height) return { width, height, data: new Uint8ClampedArray(src.data) };
  const tx = taps(src.width, width, kernel);
  const ty = taps(src.height, height, kernel);
  const mid = new Float32Array(width * src.height * 4);
  for (let y = 0; y < src.height; y++) {
    const row = y * src.width * 4;
    for (let x = 0; x < width; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      const lo = tx.first[x]!, n = tx.count[x]!, at = x * tx.span;
      for (let k = 0; k < n; k++) {
        const w = tx.weights[at + k]!;
        const p = row + (lo + k) * 4;
        r += w * src.data[p]!;
        g += w * src.data[p + 1]!;
        b += w * src.data[p + 2]!;
        a += w * src.data[p + 3]!;
      }
      const o = (y * width + x) * 4;
      mid[o] = r; mid[o + 1] = g; mid[o + 2] = b; mid[o + 3] = a;
    }
  }
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const lo = ty.first[y]!, n = ty.count[y]!, at = y * ty.span;
    for (let x = 0; x < width; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let k = 0; k < n; k++) {
        const w = ty.weights[at + k]!;
        const p = ((lo + k) * width + x) * 4;
        r += w * mid[p]!;
        g += w * mid[p + 1]!;
        b += w * mid[p + 2]!;
        a += w * mid[p + 3]!;
      }
      const o = (y * width + x) * 4;
      data[o] = toByte(r); data[o + 1] = toByte(g); data[o + 2] = toByte(b); data[o + 3] = toByte(a);
    }
  }
  return { width, height, data };
}

/** The mean and deviation FALdetector's authors normalise with (RGB, after division by 255). */
export const MEAN = [0.485, 0.456, 0.406] as const;
export const STD = [0.229, 0.224, 0.225] as const;

/** A raster as the model's input: three planes R, G, B of 32-bit floats, (value / 255 - mean) / deviation. */
export function tensor(src: Raster): Float32Array {
  const plane = src.width * src.height;
  const out = new Float32Array(plane * 3);
  for (let i = 0; i < plane; i++) {
    out[i] = (src.data[i * 4]! / 255 - MEAN[0]) / STD[0];
    out[plane + i] = (src.data[i * 4 + 1]! / 255 - MEAN[1]) / STD[1];
    out[plane * 2 + i] = (src.data[i * 4 + 2]! / 255 - MEAN[2]) / STD[2];
  }
  return out;
}

/** The side of the square the generation detector reads. */
export const DETECTOR_SIDE = 256;

/** Half of d rounded to an integer, a half going to the even neighbour (the rounding the detector's authors cropped with). */
function halfToEven(d: number): number {
  const half = Math.floor(d / 2);
  return d % 2 === 0 || half % 2 === 0 ? half : half + 1;
}

/**
 * A whole picture as the generation detector's input, as its card states it: the shorter side to 256 (linear, the
 * longer side in proportion, rounded down), the centre square of 256, then three planes R, G, B of value / 255.
 * Transparency is not read.
 */
export function detectorInput(src: Raster): Float32Array {
  const S = DETECTOR_SIDE;
  const width = src.width <= src.height ? S : Math.floor((S * src.width) / src.height);
  const height = src.width <= src.height ? Math.floor((S * src.height) / src.width) : S;
  const small = resize(src, width, height, 'linear');
  const left = halfToEven(width - S), top = halfToEven(height - S);
  const out = new Float32Array(S * S * 3);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const p = ((top + y) * width + left + x) * 4, i = y * S + x;
      out[i] = small.data[p]! / 255;
      out[S * S + i] = small.data[p + 1]! / 255;
      out[S * S * 2 + i] = small.data[p + 2]! / 255;
    }
  }
  return out;
}

/** The size the model sees a crop at: shorter side 400 (the authors'), longer side in proportion, down to a multiple of 8. */
export function netSize(width: number, height: number): { width: number; height: number } {
  const SHORT = 400;
  const long = (a: number, b: number) => Math.floor(Math.floor((SHORT * a) / b) / 8) * 8;
  return width <= height ? { width: SHORT, height: long(height, width) } : { width: long(width, height), height: SHORT };
}

/** What a flow field says, at the model's scale. */
export interface FlowStats {
  /** The largest movement, in pixels of the field. */
  max: number;
  /** The mean movement, in pixels of the field. */
  mean: number;
  /** Where the largest movement is, in pixels of the field. */
  peakX: number;
  peakY: number;
  /** False when a value is not a finite number; nothing may be built on such a field. */
  finite: boolean;
}

/** A field is two planes of width x height: u (to the right), then v (downward). */
export function flowStats(flow: Float32Array, width: number, height: number): FlowStats {
  const plane = width * height;
  let max = 0, sum = 0, peak = 0, finite = flow.length === plane * 2;
  for (let i = 0; i < plane && finite; i++) {
    const u = flow[i]!, v = flow[plane + i]!;
    const m = Math.sqrt(u * u + v * v);
    if (!(m < Infinity)) finite = false;
    sum += m;
    if (m > max) { max = m; peak = i; }
  }
  if (!finite) return { max: 0, mean: 0, peakX: 0, peakY: 0, finite };
  return { max, mean: sum / plane, peakX: peak % width, peakY: Math.floor(peak / width), finite };
}

/** One value of a field plane between its samples (bilinear, the edge repeated). */
function bilinear(plane: Float32Array, offset: number, width: number, height: number, x: number, y: number): number {
  const cx = x < 0 ? 0 : x > width - 1 ? width - 1 : x;
  const cy = y < 0 ? 0 : y > height - 1 ? height - 1 : y;
  const x0 = Math.floor(cx), y0 = Math.floor(cy);
  const x1 = x0 + 1 < width ? x0 + 1 : x0, y1 = y0 + 1 < height ? y0 + 1 : y0;
  const fx = cx - x0, fy = cy - y0;
  const top = plane[offset + y0 * width + x0]! * (1 - fx) + plane[offset + y0 * width + x1]! * fx;
  const bottom = plane[offset + y1 * width + x0]! * (1 - fx) + plane[offset + y1 * width + x1]! * fx;
  return top * (1 - fy) + bottom * fy;
}

/** The part of the crop's shorter side over which the movement fades to nothing at the crop's edge. */
export const FEATHER = 16;

/**
 * Undoes the movement a flow field describes, inside one box of a picture.
 *
 * FALdetector's reversal: the pixel at (x, y) is read from (x + u, y + v), cubic (a = -0.75), the edge repeated.
 * The authors do it on the crop at the model's size. Here the field is carried to the crop's own size (bilinear,
 * each movement scaled by the same factor), so the picture keeps its resolution, and within the outer 1/FEATHER of
 * the crop the movement fades linearly to zero, so no edge shows where the crop ends. `source` is read, `target`
 * is written (same size); outside the box nothing is written, and where the movement is zero a pixel stays as it is.
 */
export function reverseInBox(source: Raster, target: Raster, box: Box, flow: Float32Array, flowWidth: number, flowHeight: number): void {
  const width = box.right - box.left, height = box.bottom - box.top;
  const sx = flowWidth / width, sy = flowHeight / height;
  const shorter = width < height ? width : height;
  const margin = Math.floor(shorter / FEATHER) > 1 ? Math.floor(shorter / FEATHER) : 1;
  const plane = flowWidth * flowHeight;
  const W = source.width, H = source.height;
  const wx = new Float64Array(4), wy = new Float64Array(4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const edge = Math.min(x, width - 1 - x, y, height - 1 - y);
      if (edge === 0) continue;
      const fade = edge >= margin ? 1 : edge / margin;
      const fx = (x + 0.5) * sx - 0.5, fy = (y + 0.5) * sy - 0.5;
      const u = (bilinear(flow, 0, flowWidth, flowHeight, fx, fy) / sx) * fade;
      const v = (bilinear(flow, plane, flowWidth, flowHeight, fx, fy) / sy) * fade;
      if (u === 0 && v === 0) continue;
      const px = clampNumber(box.left + x + u, 0, W - 1), py = clampNumber(box.top + y + v, 0, H - 1);
      const ix = Math.floor(px), iy = Math.floor(py);
      const tx = px - ix, ty = py - iy;
      for (let k = 0; k < 4; k++) {
        wx[k] = cubic(k - 1 - tx, -0.75);
        wy[k] = cubic(k - 1 - ty, -0.75);
      }
      let r = 0, g = 0, b = 0, a = 0;
      for (let j = 0; j < 4; j++) {
        const row = clampInt(iy - 1 + j, 0, H - 1) * W;
        for (let i = 0; i < 4; i++) {
          const w = wx[i]! * wy[j]!;
          const p = (row + clampInt(ix - 1 + i, 0, W - 1)) * 4;
          r += w * source.data[p]!;
          g += w * source.data[p + 1]!;
          b += w * source.data[p + 2]!;
          a += w * source.data[p + 3]!;
        }
      }
      const o = ((box.top + y) * W + box.left + x) * 4;
      target.data[o] = toByte(r); target.data[o + 1] = toByte(g); target.data[o + 2] = toByte(b); target.data[o + 3] = toByte(a);
    }
  }
}

function clampNumber(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** The mean squared difference between the same box of two rasters, over R, G and B (the measure the tests use). */
export function meanSquaredError(a: Raster, b: Raster, box: Box): number {
  let sum = 0, n = 0;
  for (let y = box.top; y < box.bottom; y++) {
    for (let x = box.left; x < box.right; x++) {
      const p = (y * a.width + x) * 4;
      for (let c = 0; c < 3; c++) {
        const d = a.data[p + c]! - b.data[p + c]!;
        sum += d * d;
      }
      n += 3;
    }
  }
  return sum / n;
}
