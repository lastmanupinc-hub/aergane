// W7, kind 9: an upscale by interpolation. Every raster is built here by fixed integer arithmetic (W7.kit.ts); the
// resizer is written in the kit, apart from the way's code; the way finds the upscale and returns the smaller
// picture; and the test measures how close that comes to the raster before the upscale. A raster that was never
// upscaled gives no reversal, a smooth one is not read, and the same raster gives the same result.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gate } from '../src/core/gate.ts';
import { fromBytes } from '../src/core/input.ts';
import { encodeRaster } from '../src/core/png.ts';
import { reversalFault } from '../src/core/reversal.ts';
import type { Raster } from '../src/core/types.ts';
import { METHOD, way } from '../src/ways/W7/index.ts';
import { FACTORS, KERNELS, MIN_EQUAL, ZOOM, findUpscale, reverseUpscale } from '../src/ways/W7/upscale.ts';
import type { UpscaleFound, UpscaleResult } from '../src/ways/W7/upscale.ts';
import { closeness, decodePng, edit, enlarge, messenger, photo, sequence, sha256 } from './W7.kit.ts';

const KIT = { nearest: 'nearest', linear: 'linear', 'cubic a = -0.5': -0.5, 'cubic a = -0.75': -0.75 } as const;
const before = photo(96, 96, 7, 24, 200);

function found(result: UpscaleResult): UpscaleFound {
  assert.equal(result.state, 'found', result.state === 'found' ? '' : result.why);
  if (result.state !== 'found') throw new Error('not found');
  return result.found;
}

for (const factor of FACTORS) {
  for (const kernel of KERNELS) {
    test(`made larger ${factor.label} times by ${kernel}: named, and the smaller picture comes back`, () => {
      const received = enlarge(before, factor.up, factor.down, KIT[kernel]);
      const result = findUpscale(received);
      const hit = found(result);
      assert.equal(hit.factor.label, factor.label);
      assert.equal(hit.kernel, kernel);
      if (result.state !== 'found') return;
      assert.deepEqual(result.edits.map((e) => e.kind), [`upscale: made larger ${factor.label} times by ${kernel} interpolation`]);
      assert.equal(result.edits[0]!.where, 'the whole picture, every colour channel');
      assert.ok(result.edits[0]!.measure.includes(ZOOM));
      const smaller = reverseUpscale(hit);
      assert.equal(smaller.width, before.width);
      assert.equal(smaller.height, before.height);
      const back = closeness(smaller, before);
      const share = hit.fit.equal / hit.fit.samples;
      console.log(`      ${factor.label} ${kernel}: received samples equal ${(100 * share).toFixed(2)} %; smaller picture equal ${(100 * back.equal).toFixed(2)} %, largest difference ${back.largest}`);
      assert.ok(hit.fit.largest <= 1 && share * MIN_EQUAL.of >= MIN_EQUAL.equal);
      assert.ok(back.largest <= 1, `largest ${back.largest}`);
      // Linear by 2 and by 3/2 weighs the finest detail least, so the rounding of the upscale hides most there.
      assert.ok(back.equal >= (kernel === 'linear' ? 0.85 : 0.95), `equal ${back.equal}`);
      if (kernel === 'nearest') assert.equal(back.equal, 1);
    });
  }
}

test('a raster that was never upscaled gives no reversal', () => {
  assert.equal(findUpscale(photo(192, 192)).state, 'none');
});

test('40 unedited rasters of other sizes, ranges and seeds: none gives a reversal', () => {
  const next = sequence(77);
  for (let n = 0; n < 40; n += 1) {
    const width = 72 + 12 * (next() % 16);
    const height = 72 + 12 * (next() % 16);
    const result = findUpscale(photo(width, height, 2000 + n, 10 + (next() % 60), 60 + (next() % 150)));
    assert.equal(result.state, 'none', `raster ${n}: ${width} x ${height}`);
  }
});

test('a smooth picture (flat, or a gradient) equals the upscale of its own smaller copy: it is not read, and nothing is returned', () => {
  const flat = photo(192, 192);
  const gradient = photo(192, 192);
  for (let i = 0; i < flat.data.length; i += 4) {
    const x = (i / 4) % 192;
    const y = Math.floor(i / 4 / 192);
    flat.data[i] = flat.data[i + 1] = flat.data[i + 2] = 90;
    gradient.data[i] = gradient.data[i + 1] = gradient.data[i + 2] = 20 + Math.floor((x + y) / 2);
  }
  for (const raster of [flat, gradient]) {
    const result = findUpscale(raster);
    assert.equal(result.state, 'not-looked');
    assert.match(result.state === 'not-looked' ? result.why : '', /the picture is smooth/);
  }
});

test('a size that is no listed multiple, or pixels that are not opaque: not looked for', () => {
  assert.equal(findUpscale(photo(131, 131)).state, 'not-looked');
  const clear = enlarge(before, 2, 1, 'linear');
  clear.data[3] = 128;
  assert.equal(findUpscale(clear).state, 'not-looked');
});

test('after a messenger (8 x 8 DCT rounding) the upscale is not found', () => {
  assert.equal(findUpscale(messenger(enlarge(before, 2, 1, 'linear'))).state, 'none');
});

test('a resizer off the list (cubic a = -1) is not found', () => {
  assert.equal(findUpscale(enlarge(before, 2, 1, -1)).state, 'none');
});

test('a resizer that rounds halves to even is found all the same', () => {
  const even = (v: number): number => {
    const f = Math.floor(v);
    return v - f > 0.5 ? f + 1 : v - f < 0.5 ? f : f + (f & 1);
  };
  assert.equal(found(findUpscale(enlarge(before, 2, 1, 'linear', even))).kernel, 'linear');
});

test('the same raster gives the same smaller picture and the same words', () => {
  const received = enlarge(before, 2, 1, 'linear');
  const one = findUpscale(received);
  const two = findUpscale({ width: received.width, height: received.height, data: new Uint8ClampedArray(received.data) });
  assert.deepEqual(one, two);
  const smaller = reverseUpscale(found(one));
  // Across runs and engines: what W7 itself computes is pinned.
  assert.equal(sha256(new Uint8Array(smaller.data)), '16fb017835a501435e986298fffafa15988866012b22f89461376a7dd4590f10');
  assert.equal(sha256(new TextEncoder().encode(JSON.stringify(one.state === 'found' ? one.edits : []))), 'c4c7401452042b2a4c290bda71372cf6fae97a32882ac790cbf43bf7b67ece65');
});

// ---------- through the gate, with a tone edit before or after ----------

async function unfilter(raster: Raster) {
  const input = fromBytes('received.png', encodeRaster(raster));
  input.pixels = async () => raster;
  const result = await gate(input, [way]);
  const finding = result.unfilter.findings.find((f) => f.way === 'W7');
  assert.ok(finding);
  return finding;
}

const mild = photo(96, 96, 7, 60, 100);

test('through the gate: the returned file is the smaller picture, said to be an estimate', async () => {
  const finding = await unfilter(enlarge(mild, 2, 1, -0.5));
  assert.equal(finding.state, 'DETERMINISTIC_COMPLIANCE');
  assert.equal(finding.basis, 'reversal');
  assert.deepEqual(finding.edits?.map((e) => e.kind), ['upscale: made larger 2 times by cubic a = -0.5 interpolation']);
  assert.ok(finding.output !== undefined && finding.edits !== undefined);
  assert.equal(reversalFault(finding.output, METHOD, finding.edits), undefined);
  assert.ok(finding.evidence.includes('picture returned: 96 x 96 pixels, the size before the upscale'));
  const returned = decodePng(finding.output.bytes);
  assert.equal(returned.width, 96);
  const back = closeness(returned, mild);
  assert.ok(back.largest <= 1 && back.equal > 0.99, `equal ${back.equal}, largest ${back.largest}`);
});

test('gain x1.1, then made larger 3 times (cubic): the upscale is found first, then the gain; both are undone', async () => {
  const finding = await unfilter(enlarge(edit(mild, (v) => 1.1 * v), 3, 1, -0.5));
  assert.deepEqual(finding.edits?.map((e) => e.kind), [
    'upscale: made larger 3 times by cubic a = -0.5 interpolation',
    'tone: gain x1.100 (brightness, exposure, levels or a channel gain)',
  ]);
  assert.ok(finding.output !== undefined);
  assert.equal(closeness(decodePng(finding.output.bytes), mild).equal, 1);
});

test('made larger 2 times (linear), then gain x1.1: the gain is found first, then the upscale; both are undone', async () => {
  const finding = await unfilter(edit(enlarge(mild, 2, 1, 'linear'), (v) => 1.1 * v));
  assert.deepEqual(finding.edits?.map((e) => e.kind), [
    'tone: gain x1.100 (brightness, exposure, levels or a channel gain)',
    'upscale: made larger 2 times by linear interpolation',
  ]);
  assert.ok(finding.output !== undefined);
  const back = closeness(decodePng(finding.output.bytes), mild);
  assert.ok(back.largest <= 1 && back.equal > 0.95, `equal ${back.equal}, largest ${back.largest}`);
});

test('an unedited picture through the gate: nothing returned, and the finding says both were looked for', async () => {
  const finding = await unfilter(photo(192, 192));
  assert.equal(finding.state, 'NO_DETERMINISTIC_OUTCOME');
  assert.equal(finding.output, undefined);
  assert.match(finding.evidence.join(' | '), /tone: looked, not found.*upscale: looked, not found/);
});
