// Way W3 (declared invertible transform) ended in NO_DETERMINISTIC_OUTCOME for the way: no container fishifry
// accepts declares, in real use, a look or AI transform that is a filter, stated exactly, and bijective on the
// stored samples. The research is in the W3 facts. These tests execute the arithmetic the third condition
// rests on. Every vector is built here from numbers; nothing is read from disk, random or timed.

import assert from 'node:assert/strict';
import { test } from 'node:test';

const LEVELS: readonly number[] = Array.from({ length: 256 }, (_, v) => v);

function at(values: readonly number[], index: number): number {
  const value = values[index];
  if (value === undefined) throw new Error(`no sample at ${index}`);
  return value;
}

function clamp(v: number): number {
  return Math.max(0, Math.min(255, v));
}

/** The first pair of different inputs that one map sends to the same stored sample. */
function collision(map: (v: number) => number, inputs: readonly number[] = LEVELS): [number, number] | undefined {
  const seen = new Map<number, number>();
  for (const v of inputs) {
    const stored = map(v);
    const earlier = seen.get(stored);
    if (earlier !== undefined) return [earlier, v];
    seen.set(stored, v);
  }
  return undefined;
}

// --- Condition 3, part one: an exactly stated look, written back to 8-bit samples, merges earlier samples. ---

test('W3: a gain stated as an exact number clips, so two earlier samples share one stored sample', () => {
  // Gain 3/2, integer arithmetic, round half up, clip to the sample range.
  const gain = (v: number): number => clamp(Math.floor((v * 3 + 1) / 2));
  assert.equal(gain(200), 255);
  assert.equal(gain(250), 255);
  assert.ok(new Set(LEVELS.map(gain)).size < 256);
  assert.deepEqual(collision(gain), [170, 171]);
});

test('W3: a contrast stated as an exact number below 1 merges neighbours', () => {
  // Contrast 1/2 about mid-grey.
  const soften = (v: number): number => 128 + Math.trunc((v - 128) / 2);
  assert.equal(soften(128), soften(129));
  assert.equal(new Set(LEVELS.map(soften)).size, 128);
});

test('W3: a tone curve stated as integer points is not one-to-one where its slope is under 1', () => {
  // The crs namespace states a tone curve as "Array of points (Integer, Integer)". Read in the simplest exact
  // way (straight segments, round half up), the first segment sends 65 input levels onto 49 output levels.
  const points: readonly (readonly [number, number])[] = [[0, 0], [64, 48], [192, 208], [255, 255]];
  const curve = (v: number): number => {
    for (let i = 1; i < points.length; i++) {
      const [x0, y0] = points[i - 1] as readonly [number, number];
      const [x1, y1] = points[i] as readonly [number, number];
      if (v <= x1) return y0 + Math.floor(((v - x0) * (y1 - y0) * 2 + (x1 - x0)) / (2 * (x1 - x0)));
    }
    return 255;
  };
  assert.equal(curve(0), 0);
  assert.equal(curve(64), 48);
  assert.equal(curve(192), 208);
  assert.equal(curve(255), 255);
  const firstSegment = LEVELS.filter((v) => v <= 64);
  assert.ok(new Set(firstSegment.map(curve)).size <= 49);
  const pair = collision(curve);
  assert.ok(pair !== undefined);
  assert.equal(curve(pair[0]), curve(pair[1]));
  assert.notEqual(pair[0], pair[1]);
});

test('W3: saturation taken to zero sends different colours to one grey', () => {
  // Integer luma weights 77, 150, 29 (sum 256), round half up.
  const grey = (r: number, g: number, b: number): number => (77 * r + 150 * g + 29 * b + 128) >> 8;
  assert.equal(grey(10, 10, 10), 10);
  assert.equal(grey(0, 17, 4), 10);
});

// --- Positive control: what W3 would return if a container declared an exact bijection on lossless samples. ---

test('W3 control: a bijection on 8-bit samples, stored without loss, inverts to the earlier samples exactly', () => {
  const invert = (v: number): number => 255 - v;
  const permute = (v: number): number => (167 * v + 13) & 255; // 167 is odd, so this is one-to-one on 0..255
  assert.equal(new Set(LEVELS.map(permute)).size, 256);
  assert.equal(collision(permute), undefined);
  const unpermute: number[] = new Array<number>(256).fill(0);
  for (const v of LEVELS) unpermute[permute(v)] = v;

  const earlier: readonly number[] = [0, 1, 2, 64, 127, 128, 129, 200, 254, 255, 17, 99];
  assert.deepEqual(earlier.map(invert).map(invert), earlier);
  assert.deepEqual(earlier.map(permute).map((v) => at(unpermute, v)), earlier);

  // Channel rotation R,G,B -> G,B,R on interleaved triples, and its inverse.
  const rotate = (rgb: readonly number[]): number[] => rgb.map((_, i) => at(rgb, i - (i % 3) + ((i % 3) + 1) % 3));
  const unrotate = (rgb: readonly number[]): number[] => rgb.map((_, i) => at(rgb, i - (i % 3) + ((i % 3) + 2) % 3));
  assert.deepEqual(unrotate(rotate(earlier)), earlier);
  assert.notDeepEqual(rotate(earlier), earlier);
});

// --- Condition 3, part two: after lossy coding, the inverse of a bijection does not return the earlier samples. ---

// ITU-T T.81 Annex K, Table K.1 (luminance quantisation table).
const QUANT: readonly number[] = [
  16, 11, 10, 16, 24, 40, 51, 61,
  12, 12, 14, 19, 26, 58, 60, 55,
  14, 13, 16, 24, 40, 57, 69, 56,
  14, 17, 22, 29, 51, 87, 80, 62,
  18, 22, 37, 56, 68, 109, 103, 77,
  24, 35, 55, 64, 81, 104, 113, 92,
  49, 64, 78, 87, 103, 121, 120, 101,
  72, 92, 95, 98, 112, 100, 103, 99,
];

const COS: readonly number[] = Array.from({ length: 64 }, (_, i) => {
  const x = i >> 3;
  const u = i & 7;
  return Math.cos(((2 * x + 1) * u * Math.PI) / 16);
});
const scale = (u: number): number => (u === 0 ? Math.SQRT1_2 : 1);

/** One 8x8 block through a T.81 baseline path: level shift, DCT, quantise, dequantise, inverse DCT, round, clip. */
function lossy(block: readonly number[]): number[] {
  const coefficients: number[] = [];
  for (let v = 0; v < 8; v++) {
    for (let u = 0; u < 8; u++) {
      let sum = 0;
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          sum += (at(block, y * 8 + x) - 128) * at(COS, x * 8 + u) * at(COS, y * 8 + v);
        }
      }
      const q = at(QUANT, v * 8 + u);
      coefficients.push(Math.round((0.25 * scale(u) * scale(v) * sum) / q) * q);
    }
  }
  const out: number[] = [];
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      let sum = 0;
      for (let v = 0; v < 8; v++) {
        for (let u = 0; u < 8; u++) {
          sum += scale(u) * scale(v) * at(coefficients, v * 8 + u) * at(COS, x * 8 + u) * at(COS, y * 8 + v);
        }
      }
      out.push(clamp(Math.round(0.25 * sum) + 128));
    }
  }
  return out;
}

function differing(a: readonly number[], b: readonly number[]): number {
  return a.reduce((count, value, i) => count + (value === at(b, i) ? 0 : 1), 0);
}

test('W3: a bijection followed by lossy coding is not undone by its inverse', () => {
  // A fixed 8x8 block, then the samples a decoder shows for it: the earlier stored picture.
  const source: number[] = [];
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) source.push(16 + 13 * x + 9 * y + ((x * y * 7) % 23));
  const earlier = lossy(source);

  // Filter one: invert every sample (a bijection), store with the same lossy coding, apply the inverse.
  const invert = (v: number): number => 255 - v;
  const storedInverted = lossy(earlier.map(invert));
  const backFromInverted = storedInverted.map(invert);
  assert.notDeepEqual(backFromInverted, earlier);
  assert.ok(differing(backFromInverted, earlier) > 0);

  // Filter two: a one-to-one table on sample values, same storage, inverse table.
  const permute = (v: number): number => (167 * v + 13) & 255;
  const unpermute: number[] = new Array<number>(256).fill(0);
  for (const v of LEVELS) unpermute[permute(v)] = v;
  const storedPermuted = lossy(earlier.map(permute));
  const backFromPermuted = storedPermuted.map((v) => at(unpermute, v));
  assert.notDeepEqual(backFromPermuted, earlier);
  assert.ok(differing(backFromPermuted, earlier) >= 32);

  // The same inverses on samples stored without loss do return the earlier picture (the control above, on this block).
  assert.deepEqual(earlier.map(invert).map(invert), earlier);
  assert.deepEqual(earlier.map(permute).map((v) => at(unpermute, v)), earlier);
});
