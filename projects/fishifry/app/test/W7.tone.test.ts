// W7, kind 1: tone maps. Every raster is built here by fixed integer arithmetic (W7.kit.ts); a known edit is
// applied by an editor written in the kit, apart from the way's code; the way finds and reverses it; and the test
// measures how close the reversal comes to the raster before the edit. An unedited raster gives no reversal, and
// the same raster gives the same result.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Raster } from '../src/core/types.ts';
import { DRAWN, MIN_SAMPLES, findTone, gammaFamily, power, reverseTone } from '../src/ways/W7/tone.ts';
import type { ChannelTone, ToneResult } from '../src/ways/W7/tone.ts';
import { closeness, edit, messenger, photo, sequence } from './W7.kit.ts';

const EVERY = 'the whole picture, every colour channel';

function found(result: ToneResult): { channels: ChannelTone[]; kinds: string[]; where: string[]; measure: string } {
  assert.equal(result.state, 'found', result.state === 'found' ? '' : result.why);
  if (result.state !== 'found') throw new Error('not found');
  return {
    channels: result.channels,
    kinds: result.edits.map((e) => e.kind),
    where: result.edits.map((e) => e.where),
    measure: result.edits.map((e) => e.measure).join(' '),
  };
}

/** Finds, reverses, and gives the reversal with what was found. */
function undo(edited: Raster): { reversed: Raster; kinds: string[]; where: string[]; measure: string } {
  const result = found(findTone(edited));
  return { reversed: reverseTone(edited, result.channels), kinds: result.kinds, where: result.where, measure: result.measure };
}

/** Colour samples the edit did not clip at 0 or 255. */
const unclipped = (edited: Raster) => (i: number): boolean => edited.data[i]! > 0 && edited.data[i]! < 255;

/** The one difference (before minus reversed) all kept samples share, or undefined when they differ among themselves. */
function constantShift(before: Raster, reversed: Raster, keep: (i: number) => boolean): number | undefined {
  let shift: number | undefined;
  for (let i = 0; i < before.data.length; i += 1) {
    if (i % 4 === 3 || !keep(i)) continue;
    const d = before.data[i]! - reversed.data[i]!;
    if (shift === undefined) shift = d;
    else if (shift !== d) return undefined;
  }
  return shift;
}

test('an unedited raster gives no reversal', () => {
  const result = findTone(photo());
  assert.equal(result.state, 'none');
});

test('40 unedited rasters of other sizes, ranges and seeds: none gives a reversal', () => {
  const next = sequence(99);
  for (let n = 0; n < 40; n += 1) {
    const width = 64 + (next() % 200);
    const height = 64 + (next() % 200);
    const darkest = 10 + (next() % 60);
    const range = 60 + (next() % 150);
    const result = findTone(photo(width, height, 1000 + n, darkest, range));
    assert.equal(result.state, 'none', `raster ${n}: ${width} x ${height}, levels from ${darkest}, range ${range}`);
  }
});

test('contrast x1.3 about level 128: named, and every sample the edit did not clip comes back exactly', () => {
  const before = photo();
  const edited = edit(before, (v) => 128 + 1.3 * (v - 128));
  const { reversed, kinds, where, measure } = undo(edited);
  assert.deepEqual(kinds, ['tone: contrast x1.300 about level 128']);
  assert.deepEqual(where, [EVERY]);
  assert.match(measure, /The offset is not in the samples/);
  assert.ok(measure.includes(DRAWN));
  const kept = closeness(reversed, before, unclipped(edited));
  assert.equal(kept.equal, 1);
  const all = closeness(reversed, before);
  const was = closeness(edited, before);
  assert.ok(all.equal > 0.99, `equal ${all.equal}`);
  assert.ok(all.psnr > was.psnr + 15, `reversal ${all.psnr.toFixed(1)} dB, edited ${was.psnr.toFixed(1)} dB`);
});

test('gain x1.2 (brightness, exposure): named, exact where not clipped', () => {
  const before = photo();
  const edited = edit(before, (v) => 1.2 * v);
  const { reversed, kinds, where } = undo(edited);
  assert.deepEqual(kinds, ['tone: gain x1.200 (brightness, exposure, levels or a channel gain)']);
  assert.deepEqual(where, [EVERY]);
  assert.equal(closeness(reversed, before, unclipped(edited)).equal, 1);
  assert.ok(closeness(reversed, before).equal > 0.99);
});

test('a small gain, x1.04, is found and comes back whole', () => {
  const before = photo();
  const edited = edit(before, (v) => 1.04 * v);
  const { reversed, kinds } = undo(edited);
  assert.deepEqual(kinds, ['tone: gain x1.040 (brightness, exposure, levels or a channel gain)']);
  assert.equal(closeness(reversed, before).equal, 1);
});

test('an editor that computes in 32-bit floats, and one that cuts instead of rounding, are found too', () => {
  const before = photo();
  const f = Math.fround;
  const floats = edit(before, (v) => f(f(f(f(v) - f(128)) * f(1.3)) + f(128)));
  const a = undo(floats);
  assert.deepEqual(a.kinds, ['tone: contrast x1.300 about level 128']);
  assert.equal(closeness(a.reversed, before, unclipped(floats)).equal, 1);

  const cut = edit(before, (v) => Math.floor(128 + 1.3 * (v - 128)));
  const b = undo(cut);
  // Cutting is a stretch about no listed level; the gain is still measured, the offset is said to be unknown.
  assert.deepEqual(b.kinds, ['tone: linear stretch x1.300, offset unknown']);
  assert.equal(closeness(b.reversed, before, unclipped(cut)).equal, 1);
});

test('levels (black 30, white 220): the stretch is measured; the offset is not in the samples, and the finding says so', () => {
  const before = photo(128, 128, 12345, 40, 170);
  const edited = edit(before, (v) => ((v - 30) * 255) / 190);
  const { reversed, kinds, measure } = undo(edited);
  assert.deepEqual(kinds, ['tone: gain x1.342 (brightness, exposure, levels or a channel gain)']);
  assert.match(measure, /a levels stretch with a black point above 0 fits the same way/);
  // What comes back is the earlier picture with every level lower by the same whole number: its contrast is
  // restored to the level, its brightness is not.
  assert.equal(constantShift(before, reversed, unclipped(edited)), 30);
});

test('a stretch about no listed level: gain measured, "offset unknown", earlier levels a constant apart', () => {
  const before = photo();
  const edited = edit(before, (v) => 1.3 * v - 20.4);
  const { reversed, kinds, measure } = undo(edited);
  assert.deepEqual(kinds, ['tone: linear stretch x1.300, offset unknown']);
  assert.match(measure, /No listed reading fits to the sample/);
  const shift = constantShift(before, reversed, unclipped(edited));
  assert.notEqual(shift, undefined);
  assert.ok(Math.abs(shift!) <= 20, `shift ${shift}`);
});

test('gamma from the list: named, and the reversal is within 1 level of the raster before', () => {
  const before = photo();
  for (const [g, name] of [
    [0.7, 'tone: gamma 0.70'],
    [0.8, 'tone: gamma 0.80'],
    [1.5, 'tone: gamma 1.50'],
    [1 / 2.2, 'tone: gamma 1/2.20'],
  ] as const) {
    const edited = edit(before, (v) => 255 * Math.pow(v / 255, g));
    const { reversed, kinds, where } = undo(edited);
    assert.deepEqual(kinds, [name]);
    assert.deepEqual(where, [EVERY]);
    const close = closeness(reversed, before);
    const was = closeness(edited, before);
    assert.ok(close.largest <= 1, `${name}: largest difference ${close.largest}`);
    assert.ok(close.equal > 0.7, `${name}: equal ${close.equal}`);
    assert.ok(close.psnr > was.psnr + 20, `${name}: reversal ${close.psnr.toFixed(1)} dB, edited ${was.psnr.toFixed(1)} dB`);
  }
});

test('gamma 2.2 darkens so far that levels merge: found, and the reversal is closer than the edited raster', () => {
  const before = photo();
  const edited = edit(before, (v) => 255 * Math.pow(v / 255, 2.2));
  const { reversed, kinds } = undo(edited);
  assert.deepEqual(kinds, ['tone: gamma 2.20']);
  const close = closeness(reversed, before);
  assert.ok(close.largest <= 8, `largest ${close.largest}`);
  assert.ok(close.psnr > closeness(edited, before).psnr + 20);
});

test('a gamma that is not on the list is not found: nothing is returned', () => {
  const before = photo();
  for (const g of [0.817, 0.8137, 1.237]) {
    const result = findTone(edit(before, (v) => 255 * Math.pow(v / 255, g)));
    assert.equal(result.state, 'none', `gamma ${g}`);
  }
  assert.equal(gammaFamily().length, 540);
});

test('warm (red x1.15, blue x0.85): the red gain is found and undone; a gain below 1 leaves no trace and blue stays', () => {
  const before = photo();
  const edited = edit(before, (v, c) => (c === 0 ? 1.15 * v : c === 2 ? 0.85 * v : v));
  const { reversed, kinds, where } = undo(edited);
  assert.deepEqual(kinds, ['tone: gain x1.150 (brightness, exposure, levels or a channel gain)']);
  assert.deepEqual(where, ['the whole picture, the red channel']);
  const red = (i: number): boolean => i % 4 === 0;
  assert.equal(closeness(reversed, before, (i) => red(i) && unclipped(edited)(i)).equal, 1);
  assert.equal(closeness(reversed, edited, (i) => !red(i)).equal, 1);
});

test('a fade (levels pushed together) leaves no empty level: not found', () => {
  assert.equal(findTone(edit(photo(), (v) => 40 + 0.8 * v)).state, 'none');
});

test('storage is not an edit: 6 bits or 7 bits brought to 8, and video levels 16..235 brought to 0..255, are not found', () => {
  const before = photo();
  const cases: [string, Raster][] = [
    ['6 bits, scaled', edit(before, (v) => (Math.floor(v / 4) * 255) / 63)],
    ['6 bits, shifted', edit(before, (v) => Math.floor(v / 4) * 4)],
    ['7 bits, shifted', edit(before, (v) => Math.floor(v / 2) * 2)],
    ['7 bits, scaled', edit(before, (v) => (Math.floor(v / 2) * 255) / 127)],
    ['video levels', edit(edit(before, (v) => 16 + (v * 219) / 255), (v) => ((v - 16) * 255) / 219)],
  ];
  for (const [name, stored] of cases) assert.equal(findTone(stored).state, 'none', name);
});

test('where the raster cannot carry the trace W7 does not look: too few pixels, a pixel not opaque, a palette', () => {
  const small = findTone(edit(photo(32, 32), (v) => 1.2 * v));
  assert.equal(small.state, 'not-looked');
  assert.equal(32 * 32 < MIN_SAMPLES, true);

  const clear = edit(photo(), (v) => 1.2 * v);
  clear.data[4 * 77 + 3] = 254;
  assert.equal(findTone(clear).state, 'not-looked');

  const palette = edit(photo(), (v) => Math.floor(v / 52) * 52);
  assert.equal(findTone(palette).state, 'not-looked');
});

test('after a messenger recompressed the picture (8 x 8 blocks rounded) the trace is gone: not found', () => {
  const edited = edit(photo(), (v) => 128 + 1.3 * (v - 128));
  assert.equal(findTone(edited).state, 'found');
  assert.equal(findTone(messenger(edited)).state, 'none');
});

test('the same raster gives the same result, and the raster handed in is not written into', () => {
  const edited = edit(photo(), (v) => 255 * Math.pow(v / 255, 0.8));
  const copy = new Uint8ClampedArray(edited.data);
  const one = found(findTone(edited));
  const two = found(findTone({ width: edited.width, height: edited.height, data: new Uint8ClampedArray(copy) }));
  assert.deepEqual(one, two);
  assert.deepEqual(reverseTone(edited, one.channels).data, reverseTone(edited, two.channels).data);
  assert.deepEqual(edited.data, copy);
});

test('powers come from fixed series (no Math.pow in the way) and agree with the engine to 12 digits', () => {
  assert.equal(power(0, 0.5), 0);
  assert.equal(power(1, 0.5), 1);
  let worst = 0;
  for (let u = 1; u < 255; u += 1) {
    for (const g of [0.3, 0.45, 1 / 2.2, 0.8, 1.5, 2.2, 3]) {
      worst = Math.max(worst, Math.abs(power(u / 255, g) - Math.pow(u / 255, g)));
    }
  }
  assert.ok(worst < 1e-12, `worst difference ${worst}`);
});

test('known limit, on record: a drawn gradient with fewer steps than levels is read as a stretch; the finding says what it reads', () => {
  // 100 steps from 0 to 255 across, and down: nobody edited it, and its levels are exactly those of a ramp of 100
  // levels stretched x2.576. No arithmetic on the samples tells the two apart, so every finding carries DRAWN.
  const width = 100;
  const height = 100;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const p = (y * width + x) * 4;
      data[p] = Math.round((255 * x) / 99);
      data[p + 1] = Math.round((255 * y) / 99);
      data[p + 2] = 128;
      data[p + 3] = 255;
    }
  }
  const result = found(findTone({ width, height, data }));
  assert.deepEqual(result.kinds, ['tone: contrast x2.576 about level 127.5']);
  assert.ok(result.measure.includes(DRAWN));
});
