// Way W7: what it reads from a raster before any measurement. Pure functions; the raster handed in is never
// written into (it is shared by the ways).
//
// Arithmetic rule of this folder (F-0010, requirement 2: the same file gives the same output bytes): only
// + - * /, comparisons, Math.floor, Math.round, Math.sqrt, Math.abs, Math.min, Math.max and typed arrays.
// Not Math.pow, exp, log, sin, cos: ECMAScript leaves their last digits to the engine. No clock, no random draw.

import type { Raster } from '../../core/types.ts';

/** The colour channels, in the order they lie in a raster. */
export const CHANNELS = ['red', 'green', 'blue'] as const;
export type Channel = 0 | 1 | 2;

/** What is wrong with a raster, in words; undefined when it is RGBA, 8 bits a sample, of the size it states. */
export function rasterFault(raster: unknown): string | undefined {
  if (typeof raster !== 'object' || raster === null) return 'the decoded picture is not a raster';
  const { width, height, data } = raster as Partial<Raster>;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || (width as number) < 1 || (height as number) < 1) {
    return `the decoded picture states a size of ${String(width)} x ${String(height)}`;
  }
  if (!(data instanceof Uint8ClampedArray) || data.length !== (width as number) * (height as number) * 4) {
    return `the decoded picture of ${String(width)} x ${String(height)} does not hold four samples a pixel`;
  }
  return undefined;
}

/** True when every pixel is fully opaque (alpha 255). Only then are the colour samples exact (platform/pixels.ts). */
export function opaque(raster: Raster): boolean {
  const { data } = raster;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] !== 255) return false;
  }
  return true;
}

/** How often each level 0 to 255 occurs, for red, green and blue. */
export function histograms(raster: Raster): [Uint32Array, Uint32Array, Uint32Array] {
  const red = new Uint32Array(256);
  const green = new Uint32Array(256);
  const blue = new Uint32Array(256);
  const { data } = raster;
  for (let i = 0; i < data.length; i += 4) {
    red[data[i]!]! += 1;
    green[data[i + 1]!]! += 1;
    blue[data[i + 2]!]! += 1;
  }
  return [red, green, blue];
}

/**
 * True when the raster holds more than `limit` different colours. A picture of 256 colours or fewer came through a
 * palette (GIF, an indexed PNG or WebP, a drawing): whoever made the palette chose its levels, so levels that are
 * empty say nothing about a tone edit.
 */
export function moreColoursThan(raster: Raster, limit: number): boolean {
  const seen = new Uint8Array(1 << 21); // one bit for each of the 2^24 colours
  const { data } = raster;
  let count = 0;
  for (let i = 0; i < data.length; i += 4) {
    const colour = (data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!;
    const byte = colour >> 3;
    const bit = 1 << (colour & 7);
    if ((seen[byte]! & bit) === 0) {
      seen[byte]! |= bit;
      count += 1;
      if (count > limit) return true;
    }
  }
  return false;
}

/**
 * A new raster whose channels went through the given tables (a table of 256 levels for a channel, undefined to leave
 * the channel as it is). Alpha is copied.
 */
export function mapChannels(raster: Raster, tables: readonly (Uint8Array | undefined)[]): Raster {
  const from = raster.data;
  const data = new Uint8ClampedArray(from.length);
  const [red, green, blue] = tables;
  for (let i = 0; i < from.length; i += 4) {
    data[i] = red ? red[from[i]!]! : from[i]!;
    data[i + 1] = green ? green[from[i + 1]!]! : from[i + 1]!;
    data[i + 2] = blue ? blue[from[i + 2]!]! : from[i + 2]!;
    data[i + 3] = from[i + 3]!;
  }
  return { width: raster.width, height: raster.height, data };
}
