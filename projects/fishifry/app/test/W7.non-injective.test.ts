// W7, second half of the proof: even a filter that is fully known is rarely a one-to-one map of 8-bit
// pictures, so knowing it would still not return the earlier bytes. Each test shows two different inputs
// with the same output under one fixed, known transform. These are the limits way W3 inherits.
// Sources: the sRGB transfer function as in the W3C CSS Color 4 sample code (lin_sRGB, gam_sRGB);
// quantisation as in ITU-T T.81 (JPEG) A.3.3 and A.3.4; Table K.1 of the same.

import assert from 'node:assert/strict';
import { test } from 'node:test';

function at(values: ArrayLike<number>, index: number): number {
  const value = values[index];
  if (value === undefined) throw new RangeError(`no sample at ${index}`);
  return value;
}

const clip8 = (v: number): number => Math.min(255, Math.max(0, Math.round(v)));

function distinctOutputs(f: (v: number) => number): number {
  const seen = new Set<number>();
  for (let v = 0; v < 256; v++) seen.add(f(v));
  return seen.size;
}

test('clipping: a brightness offset sends two highlights to one value', () => {
  const brighten = (v: number): number => clip8(v + 100);
  assert.equal(brighten(200), 255);
  assert.equal(brighten(250), 255);
  assert.equal(distinctOutputs(brighten), 156);
});

test('rounding after a contraction: halving the contrast leaves 129 of 256 levels', () => {
  const soften = (v: number): number => clip8(128 + 0.5 * (v - 128));
  assert.equal(soften(101), soften(102));
  assert.equal(distinctOutputs(soften), 129);
});

test('gamma at 8 bits: sRGB to linear light and back each leave 183 of 256 levels', () => {
  const toLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const toSrgb = (c: number): number => (c > 0.0031308 ? 1.055 * Math.pow(c, 1 / 2.4) - 0.055 : 12.92 * c);
  const decode8 = (v: number): number => clip8(255 * toLinear(v / 255));
  const encode8 = (v: number): number => clip8(255 * toSrgb(v / 255));

  // The seven darkest codes decode to one linear code; two of the brightest linear codes encode to one.
  for (let v = 0; v <= 6; v++) assert.equal(decode8(v), 0);
  assert.equal(encode8(250), encode8(251));
  assert.equal(distinctOutputs(decode8), 183);
  assert.equal(distinctOutputs(encode8), 183);
});

test('desaturation: a colour matrix of rank 1 sends a red and a green to one grey', () => {
  const grey = (r: number, g: number, b: number): number => clip8(0.2126 * r + 0.7152 * g + 0.0722 * b);
  assert.equal(grey(255, 0, 0), 54);
  assert.equal(grey(0, 76, 0), 54);
});

test('blur: a moving average of width 3 sends a striped row and a flat row to one row', () => {
  const blur = (row: readonly number[]): number[] =>
    row.map((_, i) => clip8((at(row, (i + row.length - 1) % row.length) + at(row, i) + at(row, (i + 1) % row.length)) / 3));
  const striped = [10, 20, 30, 10, 20, 30];
  const flat = [20, 20, 20, 20, 20, 20];
  assert.notDeepEqual(striped, flat);
  assert.deepEqual(blur(striped), blur(flat));
});

test('chroma subsampling: one stored sample for four keeps their mean and nothing else', () => {
  const subsample = (block: readonly number[]): number => clip8((at(block, 0) + at(block, 1) + at(block, 2) + at(block, 3)) / 4);
  assert.equal(subsample([100, 100, 100, 100]), subsample([90, 110, 90, 110]));
  assert.equal(subsample([100, 100, 100, 100]), subsample([70, 130, 100, 100]));
});

// ---- JPEG, as ITU-T T.81 defines it ---------------------------------------------------------------------
// A.3.4: "The uniform quantizer is defined by the following equation. Rounding is to the nearest integer:
// Sq_vu = round(S_vu / Q_vu)", and dequantisation is R_vu = Sq_vu x Q_vu.

const quantise = (s: number, q: number): number => Math.round(s / q);

test('T.81 A.3.4: two coefficient values, one quantised value', () => {
  assert.equal(quantise(17, 16), 1);
  assert.equal(quantise(23, 16), 1);
  assert.equal(quantise(17, 16) * 16, 16); // both come back as 16
});

/** FDCT of one 8x8 block of 8-bit samples, after the level shift by 128 (T.81 A.3.1, A.3.3). */
function fdct(block: Uint8Array): Float64Array {
  const out = new Float64Array(64);
  for (let v = 0; v < 8; v++) {
    for (let u = 0; u < 8; u++) {
      let sum = 0;
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          sum +=
            (at(block, y * 8 + x) - 128) *
            Math.cos(((2 * x + 1) * u * Math.PI) / 16) *
            Math.cos(((2 * y + 1) * v * Math.PI) / 16);
        }
      }
      const cu = u === 0 ? Math.SQRT1_2 : 1;
      const cv = v === 0 ? Math.SQRT1_2 : 1;
      out[v * 8 + u] = 0.25 * cu * cv * sum;
    }
  }
  return out;
}

const quantiseBlock = (block: Uint8Array, table: readonly number[]): number[] =>
  Array.from(fdct(block), (s, i) => quantise(s, at(table, i)) + 0); // + 0 turns -0 into 0

test('T.81 at the finest table there is (every step 1): two different blocks, the same 64 coefficients', () => {
  const finest = new Array<number>(64).fill(1);
  const flat = new Uint8Array(64).fill(128);
  const dotted = Uint8Array.from(flat);
  dotted[27] = 129;

  // One sample differs by one level. Its largest coefficient is 0.24, under the rounding step of 0.5.
  const largest = Math.max(...Array.from(fdct(dotted), Math.abs));
  assert.ok(largest > 0.2 && largest < 0.3);
  assert.notDeepEqual(Array.from(dotted), Array.from(flat));
  assert.deepEqual(quantiseBlock(dotted, finest), quantiseBlock(flat, finest));
});

test('T.81 with its own example table K.1: a fine checkerboard and a flat block, the same 64 coefficients', () => {
  // Table K.1, luminance, in the order S_vu is indexed above (row v, column u).
  const k1 = [
    16, 11, 10, 16, 24, 40, 51, 61,
    12, 12, 14, 19, 26, 58, 60, 55,
    14, 13, 16, 24, 40, 57, 69, 56,
    14, 17, 22, 29, 51, 87, 80, 62,
    18, 22, 37, 56, 68, 109, 103, 77,
    24, 35, 55, 64, 81, 104, 113, 92,
    49, 64, 78, 87, 103, 121, 120, 101,
    72, 92, 95, 98, 112, 100, 103, 99,
  ];
  const flat = new Uint8Array(64).fill(128);
  const checker = Uint8Array.from(flat, (_, i) => 128 + (((i >> 3) + (i & 7)) % 2 === 1 ? 2 : -2));

  // The texture's largest coefficient is 13.1 where the step is 99.
  assert.ok(Math.abs(at(fdct(checker), 63)) > 13 && Math.abs(at(fdct(checker), 63)) < 13.3);
  assert.deepEqual(quantiseBlock(checker, k1), quantiseBlock(flat, k1));
  assert.deepEqual(quantiseBlock(flat, k1), new Array<number>(64).fill(0));
});
