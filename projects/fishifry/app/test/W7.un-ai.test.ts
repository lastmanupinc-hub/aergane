// W7 for "un-AI": is what a region held before an AI step a function of the picture after it?
// An AI erase, fill or expand writes the region R from the surroundings and the model's own inputs
// (weights, prompt, seed). Whatever the model is, the result does not read what R held, so every content
// of R is a candidate: L^|R| originals for L levels. The tests below hold for any such step because they
// use only that property. Every vector is fixed.

import assert from 'node:assert/strict';
import { test } from 'node:test';

function at(values: ArrayLike<number>, index: number): number {
  const value = values[index];
  if (value === undefined) throw new RangeError(`no sample at ${index}`);
  return value;
}

/** A 4x4 grey picture; the region R is the inner 2x2. */
const REGION = [5, 6, 9, 10];

/** A stand-in for any fill model: it writes R from the samples outside R only. */
function fill(picture: Uint8Array, synthesise: (outside: number[]) => number): Uint8Array {
  const outside: number[] = [];
  for (let i = 0; i < picture.length; i++) if (!REGION.includes(i)) outside.push(at(picture, i));
  const out = Uint8Array.from(picture);
  for (const i of REGION) out[i] = synthesise(outside);
  return out;
}

const mean = (values: number[]): number => Math.round(values.reduce((a, b) => a + b, 0) / values.length);
const brightest = (values: number[]): number => Math.max(...values);

test('a filled region: two originals that differ only inside it give the same bytes', () => {
  const sky = [
    90, 92, 94, 96,
    91, 0, 0, 97,
    92, 0, 0, 98,
    93, 95, 97, 99,
  ];
  const withBird = Uint8Array.from(sky);
  withBird.set([20, 25], 5);
  withBird.set([22, 30], 9);
  const withKite = Uint8Array.from(sky);
  withKite.set([250, 180], 5);
  withKite.set([240, 60], 9);

  assert.notDeepEqual(Array.from(withBird), Array.from(withKite));
  for (const model of [mean, brightest]) {
    assert.deepEqual(Array.from(fill(withBird, model)), Array.from(fill(withKite, model)));
  }
});

test('exhaustive on 3 samples of 2 bits: every output of a fill has exactly L^|R| originals', () => {
  // R is the middle sample. Three different stand-in models; the count is the same for each.
  const models: Array<(left: number, right: number) => number> = [
    (left, right) => (left + right + 1) >> 1,
    (left) => left,
    (left, right) => (3 * left + right) % 4,
  ];
  for (const model of models) {
    const originals = new Map<string, number>();
    for (let left = 0; left < 4; left++) {
      for (let middle = 0; middle < 4; middle++) {
        for (let right = 0; right < 4; right++) {
          const y = `${left}${model(left, right)}${right}`; // the output never reads `middle`
          originals.set(y, (originals.get(y) ?? 0) + 1);
        }
      }
    }
    assert.equal(originals.size, 16);
    for (const count of originals.values()) assert.equal(count, 4);
  }
});

test('a retouch that does read the region is still many-to-one: with and without the blemish, one output', () => {
  // Median of three neighbours (circular): a known, deterministic smoothing step.
  const median3 = (row: readonly number[]): number[] =>
    row.map((_, i) => {
      const window = [at(row, (i + row.length - 1) % row.length), at(row, i), at(row, (i + 1) % row.length)];
      window.sort((a, b) => a - b);
      return at(window, 1);
    });
  const blemished = [10, 200, 10, 10];
  const clear = [10, 10, 10, 10];
  assert.notDeepEqual(blemished, clear);
  assert.deepEqual(median3(blemished), median3(clear));
});

test('captured or generated: both histories fit every picture, so the pixels alone decide neither', () => {
  // Every 2-sample, 2-bit picture. A camera history: the scene held these values and nothing was applied.
  // A generator history: a function of a seed alone whose range includes these values.
  for (let a = 0; a < 4; a++) {
    for (let b = 0; b < 4; b++) {
      const y = [a, b];
      const captured = [...y];
      const generator = (seed: number): number[] => [seed % 4, Math.floor(seed / 4) % 4];
      const seed = a + 4 * b;
      assert.deepEqual(captured, y);
      assert.deepEqual(generator(seed), y);
    }
  }
});
