// Shared by the W7 tests: rasters built by fixed integer arithmetic (no file, no decoder), the edits an editor
// would apply (written here, apart from the way's own code), and the measures of how close a reversal comes.

import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { crc32 } from '../src/core/png.ts';
import type { Raster } from '../src/core/types.ts';

/** A fixed sequence of numbers 0..65535 (a linear congruential generator with a fixed start: no random draw). */
export function sequence(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state >>> 16;
  };
}

/**
 * A raster with what a photograph's channels have: a smooth shade across the picture and fine variation on top, so
 * that every level between the darkest and the lightest is used. Fully opaque.
 */
export function photo(width = 128, height = 128, seed = 12345, darkest = 24, range = 200): Raster {
  const next = sequence(seed);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const shade = darkest + Math.floor((range * (x + y)) / (width + height - 2));
      const p = (y * width + x) * 4;
      data[p] = shade + (next() % 17) - 8;
      data[p + 1] = shade + (next() % 13) - 6 + 4;
      data[p + 2] = shade + (next() % 21) - 10 - 6;
      data[p + 3] = 255;
    }
  }
  return { width, height, data };
}

/** An editor: every colour sample through `map(level, channel)`, rounded half up and clipped to 0..255. */
export function edit(raster: Raster, map: (level: number, channel: number) => number): Raster {
  const data = new Uint8ClampedArray(raster.data);
  for (let i = 0; i < data.length; i += 4) {
    for (let c = 0; c < 3; c += 1) data[i + c] = Math.min(255, Math.max(0, Math.round(map(raster.data[i + c]!, c))));
  }
  return { width: raster.width, height: raster.height, data };
}

export interface Closeness {
  /** Colour samples compared. */
  samples: number;
  /** Share of them equal. */
  equal: number;
  /** Largest difference, in levels. */
  largest: number;
  /** Peak signal-to-noise ratio in dB; Infinity when every sample is equal. */
  psnr: number;
}

/** How close raster `a` is to raster `b`, over the colour samples `keep(index)` allows (all by default). */
export function closeness(a: Raster, b: Raster, keep: (index: number) => boolean = () => true): Closeness {
  let samples = 0;
  let same = 0;
  let largest = 0;
  let squares = 0;
  for (let i = 0; i < a.data.length; i += 1) {
    if (i % 4 === 3 || !keep(i)) continue;
    const d = Math.abs(a.data[i]! - b.data[i]!);
    samples += 1;
    if (d === 0) same += 1;
    if (d > largest) largest = d;
    squares += d * d;
  }
  const psnr = squares === 0 ? Infinity : 10 * Math.log10((255 * 255 * samples) / squares);
  return { samples, equal: same / samples, largest, psnr };
}

export function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/**
 * What a messenger does to a picture on the way: each 8 x 8 block of each channel through a discrete cosine
 * transform, its coefficients rounded to multiples of a step that grows with frequency (ITU-T T.81 A.3.3, A.3.4),
 * and back. Width and height are multiples of 8.
 */
export function messenger(raster: Raster, step = (u: number, v: number): number => 3 + u + v): Raster {
  const { width, height } = raster;
  const data = new Uint8ClampedArray(raster.data);
  const cos: number[][] = [];
  for (let x = 0; x < 8; x += 1) {
    cos.push([]);
    for (let u = 0; u < 8; u += 1) cos[x]!.push(Math.cos(((2 * x + 1) * u * Math.PI) / 16));
  }
  const scale = (u: number): number => (u === 0 ? Math.SQRT1_2 : 1);
  const block = new Float64Array(64);
  const coefficients = new Float64Array(64);
  for (let c = 0; c < 3; c += 1) {
    for (let by = 0; by < height; by += 8) {
      for (let bx = 0; bx < width; bx += 8) {
        for (let y = 0; y < 8; y += 1) for (let x = 0; x < 8; x += 1) block[y * 8 + x] = raster.data[((by + y) * width + bx + x) * 4 + c]! - 128;
        for (let v = 0; v < 8; v += 1) {
          for (let u = 0; u < 8; u += 1) {
            let sum = 0;
            for (let y = 0; y < 8; y += 1) for (let x = 0; x < 8; x += 1) sum += block[y * 8 + x]! * cos[x]![u]! * cos[y]![v]!;
            const q = step(u, v);
            coefficients[v * 8 + u] = Math.round((0.25 * scale(u) * scale(v) * sum) / q) * q;
          }
        }
        for (let y = 0; y < 8; y += 1) {
          for (let x = 0; x < 8; x += 1) {
            let sum = 0;
            for (let v = 0; v < 8; v += 1) for (let u = 0; u < 8; u += 1) sum += scale(u) * scale(v) * coefficients[v * 8 + u]! * cos[x]![u]! * cos[y]![v]!;
            data[((by + y) * width + bx + x) * 4 + c] = Math.min(255, Math.max(0, Math.round(0.25 * sum + 128)));
          }
        }
      }
    }
  }
  return { width, height, data };
}

/** A PNG's bytes with one more chunk put in right after its header. */
export function withChunk(png: Uint8Array, type: string, body: Uint8Array): Uint8Array {
  const at = 8 + 25; // signature, then the header chunk of 4 + 4 + 13 + 4 bytes
  const chunk = new Uint8Array(12 + body.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, body.length);
  for (let i = 0; i < 4; i += 1) chunk[4 + i] = type.charCodeAt(i);
  chunk.set(body, 8);
  view.setUint32(8 + body.length, crc32(chunk, 4, 8 + body.length));
  const out = new Uint8Array(png.length + chunk.length);
  out.set(png.subarray(0, at), 0);
  out.set(chunk, at);
  out.set(png.subarray(at), at + chunk.length);
  return out;
}

/** The pixels of a PNG written by fishifry's fixed encoder (8 bits, RGB or RGBA, filter 0, no interlace). */
export function decodePng(png: Uint8Array): Raster {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  const channels = png[25] === 6 ? 4 : 3;
  const parts: Uint8Array[] = [];
  for (let at = 8; at + 12 <= png.length; ) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(png[at + 4]!, png[at + 5]!, png[at + 6]!, png[at + 7]!);
    if (type === 'IDAT') parts.push(png.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const rows = inflateSync(Buffer.concat(parts));
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    const row = y * (width * channels + 1);
    if (rows[row] !== 0) throw new Error(`row ${y} has filter ${rows[row]}`);
    for (let x = 0; x < width; x += 1) {
      const from = row + 1 + x * channels;
      const to = (y * width + x) * 4;
      data[to] = rows[from]!;
      data[to + 1] = rows[from + 1]!;
      data[to + 2] = rows[from + 2]!;
      data[to + 3] = channels === 4 ? rows[from + 3]! : 255;
    }
  }
  return { width, height, data };
}

/**
 * A resizer, written apart from the way's code: the picture made `up / down` times larger. Output pixel (i, j) reads
 * the smaller picture at ((i + 0.5) * down / up - 0.5, (j + 0.5) * down / up - 0.5); edge pixels repeat; `kernel` is
 * 'nearest', 'linear' or a cubic's `a` (Keys). One rounding at the end, half up, by default; `round` may differ.
 */
export function enlarge(
  raster: Raster,
  up: number,
  down: number,
  kernel: 'nearest' | 'linear' | number,
  round: (value: number) => number = (v) => Math.floor(v + 0.5),
): Raster {
  const width = (raster.width * up) / down;
  const height = (raster.height * up) / down;
  const data = new Uint8ClampedArray(width * height * 4);
  const weigh = (d: number): number => {
    const x = Math.abs(d);
    if (kernel === 'nearest') return 0;
    if (kernel === 'linear') return x < 1 ? 1 - x : 0;
    if (x <= 1) return (kernel + 2) * x * x * x - (kernel + 3) * x * x + 1;
    if (x < 2) return kernel * x * x * x - 5 * kernel * x * x + 8 * kernel * x - 4 * kernel;
    return 0;
  };
  const at = (x: number, y: number, c: number): number =>
    raster.data[(Math.min(raster.height - 1, Math.max(0, y)) * raster.width + Math.min(raster.width - 1, Math.max(0, x))) * 4 + c]!;
  for (let j = 0; j < height; j += 1) {
    const cy = ((j + 0.5) * down) / up - 0.5;
    for (let i = 0; i < width; i += 1) {
      const cx = ((i + 0.5) * down) / up - 0.5;
      for (let c = 0; c < 3; c += 1) {
        let sum = 0;
        if (kernel === 'nearest') {
          sum = at(Math.floor(((2 * i + 1) * down) / (2 * up)), Math.floor(((2 * j + 1) * down) / (2 * up)), c);
        } else {
          for (let y = Math.floor(cy) - 1; y <= Math.floor(cy) + 2; y += 1) {
            const wy = weigh(cy - y);
            if (wy === 0) continue;
            for (let x = Math.floor(cx) - 1; x <= Math.floor(cx) + 2; x += 1) sum += wy * weigh(cx - x) * at(x, y, c);
          }
        }
        data[(j * width + i) * 4 + c] = Math.min(255, Math.max(0, round(sum)));
      }
      data[(j * width + i) * 4 + 3] = 255;
    }
  }
  return { width, height, data };
}

/** A raster with every colour sample replaced by the rounded mean of the (2 r + 1) x (2 r + 1) samples around it: a picture with nothing fine in it. */
export function soften(raster: Raster, r: number): Raster {
  const { width, height } = raster;
  const data = new Uint8ClampedArray(raster.data);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      for (let c = 0; c < 3; c += 1) {
        let sum = 0;
        let n = 0;
        for (let v = Math.max(0, y - r); v <= Math.min(height - 1, y + r); v += 1) {
          for (let u = Math.max(0, x - r); u <= Math.min(width - 1, x + r); u += 1) {
            sum += raster.data[(v * width + u) * 4 + c]!;
            n += 1;
          }
        }
        data[(y * width + x) * 4 + c] = Math.round(sum / n);
      }
    }
  }
  return { width, height, data };
}
