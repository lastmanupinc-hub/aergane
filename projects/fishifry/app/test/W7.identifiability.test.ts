// W7, blind estimate-and-invert: is the picture before the filter a function of the picture after it?
// These tests are the proof that it is not. A picture is its sample array; a filter is a function on
// sample arrays; "the same output" means the same bytes. Every vector is fixed, nothing is random.
//
// The question in symbols: X is the set of pictures, F a family of filters X -> X, y = T(x) is seen,
// x and T are not. A blind inverse is one function g with g(T(x)) = x for every T in F and every x in X.
// The candidates for one output are S(y) = { x : T(x) = y for some T in F }; g exists exactly when every
// S(y) on the range has one member.

import assert from 'node:assert/strict';
import { test } from 'node:test';

type Picture = Uint8Array;
type Filter = (x: Picture) => Picture;

function at(values: ArrayLike<number>, index: number): number {
  const value = values[index];
  if (value === undefined) throw new RangeError(`no sample at ${index}`);
  return value;
}

function at2<T>(values: readonly T[], index: number): T {
  const value = values[index];
  if (value === undefined) throw new RangeError(`no item at ${index}`);
  return value;
}

const clip8 = (v: number): number => Math.min(255, Math.max(0, Math.round(v)));
const pointwise = (f: (v: number) => number): Filter => (x) => Uint8Array.from(x, (v) => clip8(f(v)));
const identity: Filter = (x) => Uint8Array.from(x);
const bytes = (x: Picture): number[] => Array.from(x);

test('one output, two unknowns: two pictures under two brightness offsets give the same bytes', () => {
  const x1 = Uint8Array.from([10, 60, 110, 160]);
  const x2 = Uint8Array.from([20, 70, 120, 170]);
  const y1 = pointwise((v) => v + 40)(x1);
  const y2 = pointwise((v) => v + 30)(x2);
  assert.notDeepEqual(bytes(x1), bytes(x2));
  assert.deepEqual(bytes(y1), bytes(y2));
  assert.deepEqual(bytes(y1), [50, 100, 150, 200]);
});

test('one output, two unknowns: two pictures under two gains give the same bytes', () => {
  const x1 = Uint8Array.from([40, 80, 120]);
  const x2 = Uint8Array.from([20, 40, 60]);
  const y1 = pointwise((v) => v * 2)(x1);
  const y2 = pointwise((v) => v * 4)(x2);
  assert.notDeepEqual(bytes(x1), bytes(x2));
  assert.deepEqual(bytes(y1), bytes(y2));
});

test('a filtered picture is also an unfiltered picture: "no filter" always fits the bytes', () => {
  const x = Uint8Array.from([30, 90, 150, 210]);
  const warm = pointwise((v) => v * 1.1 + 5);
  const y = warm(x);
  assert.notDeepEqual(bytes(y), bytes(x)); // the filter changed the picture
  assert.deepEqual(bytes(identity(y)), bytes(y)); // and (no filter, y) gives the very same bytes as (warm, x)
  // So S(y) holds at least x and y: the bytes do not say whether y was filtered at all.
});

// ---- The theorem, checked exhaustively on a space small enough to enumerate ----------------------------
// Proposition. g with g(T(x)) = x for every T in F and x in X exists exactly when, for all T1, T2 in F
// (T1 = T2 included), T1(x1) = T2(x2) implies x1 = x2. So every member is injective, and no two members
// may reach a common output from different inputs. For maps X -> X on a finite X an injective map is a
// bijection, g is then the inverse of every member, and so F has exactly one member. If "no filter" (the
// identity) is in F, no other member may change any picture, on any X, finite or not:
// T(x) = identity(T(x)) forces g(T(x)) to be both x and T(x).

/** A level map on three levels, as the list of its values: map[v] is the image of level v. */
type LevelMap = readonly [number, number, number];

function allLevelMaps(): LevelMap[] {
  const maps: LevelMap[] = [];
  for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) for (let c = 0; c < 3; c++) maps.push([a, b, c]);
  return maps;
}

/** True when no output of t1 is also an output of t2 from a different input. */
function agreeBackwards(t1: LevelMap, t2: LevelMap): boolean {
  for (let x1 = 0; x1 < 3; x1++) {
    for (let x2 = 0; x2 < 3; x2++) {
      if (at(t1, x1) === at(t2, x2) && x1 !== x2) return false;
    }
  }
  return true;
}

/** True when one function g undoes every member: g(T(x)) = x for every T in the family and every x. */
function hasOneInverse(family: readonly LevelMap[]): boolean {
  for (const t1 of family) for (const t2 of family) if (!agreeBackwards(t1, t2)) return false;
  return true;
}

test('theorem, exhaustive on 3 levels: a family has one inverse only if it is a single bijection', () => {
  const maps = allLevelMaps();
  assert.equal(maps.length, 27);

  // Families of one filter: the 6 bijections have an inverse, the 21 other maps do not.
  const single = maps.filter((t) => hasOneInverse([t]));
  assert.equal(single.length, 6);
  for (const t of single) assert.equal(new Set(t).size, 3);

  // Families of two different filters: none of the 351 has one inverse. Every larger family contains one
  // of these, so it has none either.
  let pairs = 0;
  let invertiblePairs = 0;
  for (let i = 0; i < maps.length; i++) {
    for (let j = i + 1; j < maps.length; j++) {
      pairs++;
      if (hasOneInverse([at2(maps, i), at2(maps, j)])) invertiblePairs++;
    }
  }
  assert.equal(pairs, 351);
  assert.equal(invertiblePairs, 0);
});

test('theorem, exhaustive on 3 levels: if "no filter" is possible, no filter that changes anything is', () => {
  const none: LevelMap = [0, 1, 2];
  const compatibleWithNone = allLevelMaps().filter((t) => hasOneInverse([none, t]));
  assert.deepEqual(compatibleWithNone, [none]);
});

// ---- A realistic restricted family: tone curves --------------------------------------------------------
// Pictures: 4 samples of 2 bits (256 pictures). Family: every non-decreasing level map (the tone curves),
// applied to each sample. Then the same with one more filter people use: the negative.

const LEVELS = 4;
const SAMPLES = 4;

function allPictures(): number[][] {
  const pictures: number[][] = [];
  const total = LEVELS ** SAMPLES;
  for (let n = 0; n < total; n++) {
    const picture: number[] = [];
    let rest = n;
    for (let i = 0; i < SAMPLES; i++) {
      picture.push(rest % LEVELS);
      rest = Math.floor(rest / LEVELS);
    }
    pictures.push(picture);
  }
  return pictures;
}

function toneCurves(): number[][] {
  const curves: number[][] = [];
  for (let a = 0; a < LEVELS; a++)
    for (let b = a; b < LEVELS; b++)
      for (let c = b; c < LEVELS; c++) for (let d = c; d < LEVELS; d++) curves.push([a, b, c, d]);
  return curves;
}

const key = (picture: readonly number[]): string => picture.join('');

/** S(y) for every y, as a map from y to the set of pictures some family member sends to y. */
function candidates(family: readonly number[][]): Map<string, Set<string>> {
  const sets = new Map<string, Set<string>>();
  for (const x of allPictures()) {
    for (const curve of family) {
      const y = key(x.map((v) => at(curve, v)));
      let set = sets.get(y);
      if (set === undefined) {
        set = new Set<string>();
        sets.set(y, set);
      }
      set.add(key(x));
    }
  }
  return sets;
}

test('tone curves, exhaustive on 256 pictures: only a picture that uses every level has one candidate', () => {
  const curves = toneCurves();
  assert.equal(curves.length, 35);
  const sets = candidates(curves);
  assert.equal(sets.size, 256); // the identity is a tone curve, so every picture is an output

  const determined = [...sets].filter(([, set]) => set.size === 1).map(([y]) => y);
  // 24 of 256: exactly the pictures in which all four levels occur. For the other 232 the bytes fit two or
  // more originals even inside this one family, and this is with the family itself taken as known.
  assert.equal(determined.length, 24);
  for (const y of determined) assert.equal(new Set(y).size, LEVELS);
  for (const [y, set] of sets) if (new Set(y).size < LEVELS) assert.ok(set.size >= 2, y);
});

test('tone curves plus the negative, exhaustive: no picture at all has one candidate', () => {
  const negative = [3, 2, 1, 0];
  const sets = candidates([...toneCurves(), negative]);
  assert.equal(sets.size, 256);
  let fewest = Number.MAX_SAFE_INTEGER;
  for (const set of sets.values()) fewest = Math.min(fewest, set.size);
  assert.equal(fewest, 2);
  // The 24 survivors of the last test existed only because the family was assumed to end at tone curves.
  // That assumption is knowledge about what was applied: a record, which is way W3's subject, not this way's.
});

test('with no record the family is every function: each other picture is a candidate, by an invertible filter too', () => {
  const pictures = allPictures().slice(0, 16);
  for (const y of pictures) {
    for (const x of pictures) {
      if (key(x) === key(y)) continue;
      // "replace the picture with y" (an overlay at full opacity; a generator) sends x to y:
      const replace = (_: readonly number[]): readonly number[] => y;
      assert.equal(key(replace(x)), key(y));
      // and so does a bijection of the picture space, the one that swaps x and y and fixes the rest:
      const swap = (p: readonly number[]): readonly number[] => (key(p) === key(x) ? y : key(p) === key(y) ? x : p);
      assert.equal(key(swap(x)), key(y));
      assert.equal(key(swap(swap(x))), key(x));
    }
  }
});

// ---- Estimating from the samples ------------------------------------------------------------------------
// An estimator replaces the missing record with a prior about pictures. Grey-world: "the average of an
// unfiltered picture is grey", so scale each channel to the common mean.

function greyWorld(rgb: Picture): Picture {
  const sums = [0, 0, 0];
  const pixels = rgb.length / 3;
  for (let i = 0; i < rgb.length; i++) sums[i % 3] = at(sums, i % 3) + at(rgb, i);
  const means = sums.map((s) => s / pixels);
  const grey = (at(means, 0) + at(means, 1) + at(means, 2)) / 3;
  return Uint8Array.from(rgb, (v, i) => clip8((v * grey) / at(means, i % 3)));
}

test('an estimate from a prior changes a picture nobody filtered, and the bytes cannot say when it is wrong', () => {
  // History A: a red wall, photographed, no filter.
  const redWall = Uint8Array.from([200, 50, 50, 200, 50, 50, 200, 50, 50, 200, 50, 50]);
  // History B: a grey wall, photographed, then a red tint (gains 2, 0.5, 0.5).
  const greyWall = Uint8Array.from([100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100]);
  const gains = [2, 0.5, 0.5];
  const tinted = Uint8Array.from(greyWall, (v, i) => clip8(v * at(gains, i % 3)));

  assert.deepEqual(bytes(tinted), bytes(redWall)); // one file, two histories
  const estimate = greyWorld(redWall);
  assert.deepEqual(bytes(estimate), bytes(greyWall)); // right for history B
  assert.notDeepEqual(bytes(estimate), bytes(redWall)); // wrong for history A: it altered an original
});
