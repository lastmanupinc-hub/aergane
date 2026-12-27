// The fixed pipeline (W4 pipeline 1): stored samples -> linear -> white balance -> demosaic -> colour -> sRGB bytes.
// No trained model, no look, no randomness, no clock. Same file in, same bytes out, on every engine (see color.ts).

import type { MediaInput } from '../../core/types.ts';
import { encodeTableSrgb } from './color.ts';
import type { RawImage } from './dng.ts';
import { Malformed, bytes } from './tiff.ts';

export const PIPELINE = 'W4 pipeline 1';

export type Method = 'bilinear' | 'cell';

export interface Developed {
  width: number;
  height: number;
  /** 8-bit sRGB, 3 bytes per pixel, rows top to bottom as the picture is meant to be seen. */
  rgb: Uint8Array;
  method: Method;
}

const CHUNK = 4 << 20;

/** The stored samples of the main image, row by row. */
export async function readPlane(input: MediaInput, raw: RawImage): Promise<Uint16Array> {
  const { width, height, bits, layout, little } = raw;
  const plane = new Uint16Array(width * height);
  const rowBytes = (n: number) => (bits === 16 ? n * 2 : bits === 8 ? n : Math.ceil((n * bits) / 8));

  const decode = (src: Uint8Array, at: number, to: number, n: number): void => {
    if (bits === 16) {
      for (let i = 0; i < n; i++) {
        const a = src[at + 2 * i]!;
        const b = src[at + 2 * i + 1]!;
        plane[to + i] = little ? a | (b << 8) : (a << 8) | b;
      }
    } else if (bits === 8) {
      plane.set(src.subarray(at, at + n), to);
    } else {
      // TIFF packs other depths most significant bit first, each row starting on a byte.
      let acc = 0;
      let held = 0;
      let p = at;
      for (let i = 0; i < n; i++) {
        while (held < bits) {
          acc = (acc << 8) | src[p++]!;
          held += 8;
        }
        held -= bits;
        plane[to + i] = (acc >> held) & ((1 << bits) - 1);
        acc &= (1 << held) - 1;
      }
    }
  };

  if (layout.tiles) {
    const across = Math.ceil(width / layout.unitWidth);
    const perRow = rowBytes(layout.unitWidth);
    for (let t = 0; t < layout.offsets.length; t++) {
      if (layout.counts[t]! < perRow * layout.unitRows) throw new Malformed(`tile ${t} is shorter than its rows`);
      const tile = await bytes(input, layout.offsets[t]!, perRow * layout.unitRows);
      const x = (t % across) * layout.unitWidth;
      const y = Math.floor(t / across) * layout.unitRows;
      for (let r = 0; r < layout.unitRows && y + r < height; r++) {
        decode(tile, r * perRow, (y + r) * width + x, Math.min(layout.unitWidth, width - x));
      }
    }
  } else {
    const perRow = rowBytes(width);
    const step = Math.max(1, Math.floor(CHUNK / perRow));
    for (let s = 0; s < layout.offsets.length; s++) {
      const first = s * layout.unitRows;
      const rows = Math.min(layout.unitRows, height - first);
      if (layout.counts[s]! < rows * perRow) throw new Malformed(`strip ${s} is shorter than its rows`);
      for (let done = 0; done < rows; done += step) {
        const take = Math.min(step, rows - done);
        const chunk = await bytes(input, layout.offsets[s]! + done * perRow, take * perRow);
        for (let r = 0; r < take; r++) decode(chunk, r * perRow, (first + done + r) * width, width);
      }
    }
  }
  return plane;
}

/** Develops the stored samples. `bilinear` keeps every pixel; `cell` makes one pixel from each 2 by 2 cell of the mosaic. */
export function develop(plane: Uint16Array, raw: RawImage, method: Method = 'bilinear'): Developed {
  const { active, crop, color, neutral, toSrgb: m, table, white, black, blackDim, blackH, blackV } = raw;
  const encode = encodeTableSrgb();

  // One row of the active area: linear, black subtracted, scaled to white, white balanced, clipped to 0..1.
  const cache = new Map<number, Float64Array>();
  const row = (y: number): Float64Array => {
    let values = cache.get(y);
    if (values) return values;
    values = new Float64Array(active.width);
    const base = (active.top + y) * raw.width + active.left;
    for (let x = 0; x < active.width; x++) {
      const stored = plane[base + x]!;
      const linear = table ? table[Math.min(stored, table.length - 1)]! : stored;
      const zero = black[(y % blackDim[0]) * blackDim[1] + (x % blackDim[1])]! + (blackH ? blackH[x]! : 0) + (blackV ? blackV[y]! : 0);
      const v = (linear - zero) / (white - zero) / neutral[color[(y & 1) * 2 + (x & 1)]!]!;
      values[x] = v > 1 ? 1 : v > 0 ? v : 0;
    }
    if (cache.size >= 4) cache.delete(cache.keys().next().value as number);
    cache.set(y, values);
    return values;
  };

  let cw: number;
  let ch: number;
  let pixel: (i: number, j: number, out: Float64Array) => void;
  if (method === 'bilinear') {
    cw = crop.width;
    ch = crop.height;
    pixel = (i, j, out) => {
      const x = crop.x + i;
      const y = crop.y + j;
      const own = color[(y & 1) * 2 + (x & 1)]!;
      const sum = [0, 0, 0];
      const n = [0, 0, 0];
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= active.height) continue;
        const values = row(yy);
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= active.width) continue;
          const c = color[(yy & 1) * 2 + (xx & 1)]!;
          if (c === own && (dx !== 0 || dy !== 0)) continue; // its own colour is the sample itself
          sum[c]! += values[xx]!;
          n[c]!++;
        }
      }
      for (let c = 0; c < 3; c++) out[c] = sum[c]! / n[c]!;
    };
  } else {
    const x0 = crop.x + (crop.x & 1);
    const y0 = crop.y + (crop.y & 1);
    cw = Math.floor((crop.x + crop.width - x0) / 2);
    ch = Math.floor((crop.y + crop.height - y0) / 2);
    if (cw < 1 || ch < 1) throw new Malformed('the cropped image holds no whole 2 by 2 cell');
    const count = [0, 0, 0];
    for (const c of color) count[c]!++;
    pixel = (i, j, out) => {
      out[0] = out[1] = out[2] = 0;
      for (let k = 0; k < 4; k++) out[color[k]!]! += row(y0 + 2 * j + (k >> 1))[x0 + 2 * i + (k & 1)]!;
      for (let c = 0; c < 3; c++) out[c]! /= count[c]!;
    };
  }

  const turned = raw.orientation >= 5;
  const width = turned ? ch : cw;
  const height = turned ? cw : ch;
  const rgb = new Uint8Array(width * height * 3);
  const v = new Float64Array(3);
  for (let j = 0; j < ch; j++) {
    for (let i = 0; i < cw; i++) {
      pixel(i, j, v);
      let u: number;
      let w: number;
      switch (raw.orientation) {
        case 2: u = cw - 1 - i; w = j; break;
        case 3: u = cw - 1 - i; w = ch - 1 - j; break;
        case 4: u = i; w = ch - 1 - j; break;
        case 5: u = j; w = i; break;
        case 6: u = ch - 1 - j; w = i; break;
        case 7: u = ch - 1 - j; w = cw - 1 - i; break;
        case 8: u = j; w = cw - 1 - i; break;
        default: u = i; w = j;
      }
      const at = (w * width + u) * 3;
      for (let c = 0; c < 3; c++) {
        const linear = m[c * 3]! * v[0]! + m[c * 3 + 1]! * v[1]! + m[c * 3 + 2]! * v[2]!;
        const clipped = linear > 1 ? 1 : linear > 0 ? linear : 0;
        rgb[at + c] = encode[Math.floor(clipped * 65535 + 0.5)]!;
      }
    }
  }
  return { width, height, rgb, method };
}
