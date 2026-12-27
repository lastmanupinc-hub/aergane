// W8 with its real models, in the runtime that ships (onnxruntime-web, WebAssembly, one thread), on the pair
// FALdetector's own repository carries: examples/original.jpg and examples/modified.jpg, the second made from the
// first with Photoshop's Face-Aware Liquify by the model's authors (Apache-2.0 with the repository). The known edit
// is theirs; the reversal is measured against the picture before the edit.
//
// The models, the runtime and the pair are not in the home. `projects/fishifry/fetch-w8` puts them in
// ~/toolchains/w8-assets (or FISHIFRY_W8_ASSETS). Where they are absent these tests are skipped and say so; set
// FISHIFRY_W8_REQUIRED=1 to make their absence a failure.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

import { reversalFault } from '../src/core/reversal.ts';
import type { Finding, MediaInput, Raster } from '../src/core/types.ts';
import { makeWay, METHOD, read, readGeneration, SIGN_FROM, WARPED_FROM } from '../src/ways/W8/index.ts';
import { meanSquaredError } from '../src/ways/W8/math.ts';
import { MODELS, openModels } from '../src/ways/W8/models.ts';
import type { Assets } from '../src/ways/W8/models.ts';

// FISHIFRY_W8_ASSETS names the folder fetch-w8 made (it holds app/ and test/). build.mjs gives the same name to the
// app/ folder inside it, so that is read as its parent.
const named = process.env.FISHIFRY_W8_ASSETS ?? join(homedir(), 'toolchains', 'w8-assets');
const dir = basename(named) === 'app' && existsSync(join(named, MODELS.local.file)) ? dirname(named) : named;
const present = existsSync(join(dir, 'app', MODELS.local.file)) && existsSync(join(dir, 'test', 'modified.rgba'));
if (!present && process.env.FISHIFRY_W8_REQUIRED === '1') throw new Error(`W8's models are not in ${dir}: run projects/fishifry/fetch-w8`);
const skip = present ? false : `W8's models are not in ${dir}; run projects/fishifry/fetch-w8`;

const assets: Assets = {
  bytes: async (file) => new Uint8Array(await readFile(join(dir, 'app', file))),
  module: (file) => import(pathToFileURL(join(dir, 'app', file)).href),
};

/** One of the pair, as fetch-w8 decoded it: width, height (32 bits, little endian), then RGBA rows. */
function picture(name: string): Raster {
  const bytes = readFileSync(join(dir, 'test', `${name}.rgba`));
  const width = bytes.readUInt32LE(0), height = bytes.readUInt32LE(4);
  return { width, height, data: new Uint8ClampedArray(bytes.buffer, bytes.byteOffset + 8, width * height * 4) };
}

const inputOf = (raster: Raster): MediaInput => ({
  name: 'received.jpg',
  size: 1,
  read: async () => new Uint8Array(0),
  container: { format: 'jpeg', kind: 'picture', mime: 'image/jpeg', detail: 'test' },
  pixels: async () => raster,
});
const way = makeWay(() => openModels(assets));
const unfilter = (findings: Finding[]): Finding => findings.find((f) => f.operation === 'unfilter')!;
const hash = (bytes: Uint8Array | Uint8ClampedArray): string => createHash('sha256').update(bytes).digest('hex');
/** SHA-256 of the edited picture's pixels as decoded by fetch-w8, and of the reversal W8 writes for them. */
const PAIR = {
  modified: '4221d66cfedd217eec92719dfbbf64d812b083efe0de1077b897555fbaab0da6',
  reversed: '73f1ed04c77c0f62952d104eaf6896a706723724f45782d7d9be3e1a500096f2',
};
const psnr = (mse: number): number => (10 * Math.log(65025 / mse)) / Math.LN10;

test('W8 model: the authors\' warped face is found, reversed, and the reversal is nearer the picture before the edit', { skip, timeout: 600_000 }, async (t) => {
  const modified = picture('modified'), original = picture('original');
  const models = await openModels(assets);
  let reading;
  try {
    reading = await read(modified, models);
  } finally {
    await models.release();
  }
  assert.equal(reading.found, 1, 'one face in the picture');
  const face = reading.faces[0]!;
  t.diagnostic(`crop (${face.crop.left}, ${face.crop.top}) to (${face.crop.right}, ${face.crop.bottom}); classifier ${face.probability}; flow max ${face.flow?.max}, mean ${face.flow?.mean}`);
  assert.ok(face.probability! >= WARPED_FROM, `the classifier calls the edited face warped: ${face.probability}`);
  assert.ok(face.reversed && reading.raster);
  const before = meanSquaredError(modified, original, face.crop), after = meanSquaredError(reading.raster!, original, face.crop);
  t.diagnostic(`against the picture before the edit, inside the crop: edited ${psnr(before).toFixed(2)} dB (mean squared error ${before.toFixed(2)}), reversed ${psnr(after).toFixed(2)} dB (${after.toFixed(2)})`);
  assert.ok(after < before, `the reversal is nearer the picture before the edit: ${after} against ${before}`);
  // outside the crop no byte changed
  const outside = { left: 0, top: 0, right: modified.width, bottom: face.crop.top };
  assert.equal(meanSquaredError(reading.raster!, modified, outside), 0);
});

test('W8 model: the same file gives the same bytes, and the file says it is an estimate', { skip, timeout: 600_000 }, async (t) => {
  const modified = picture('modified');
  const first = unfilter(await way.probe(inputOf(modified)));
  assert.equal(first.state, 'DETERMINISTIC_COMPLIANCE');
  assert.equal(first.basis, 'reversal');
  assert.deepEqual(first.method, METHOD);
  assert.equal(reversalFault(first.output!, first.method!, first.edits!), undefined);
  const second = unfilter(await way.probe(inputOf(modified)));
  t.diagnostic(`output ${first.output!.bytes.length} bytes, SHA-256 ${hash(first.output!.bytes)}`);
  t.diagnostic(`edit: ${first.edits![0]!.where}; ${first.edits![0]!.measure}`);
  assert.equal(hash(second.output!.bytes), hash(first.output!.bytes));
  // Across processes and hosts: when the pair was decoded to the pixels this value was measured on (fetch-w8 fixes
  // the decoder's version), the output is this file, byte for byte. Measured on the Sprite, 2026-12-27.
  if (hash(modified.data) === PAIR.modified) assert.equal(hash(first.output!.bytes), PAIR.reversed);
  else t.diagnostic('the pair was decoded to other pixels than the measured ones; the fixed output hash was not compared');
  assert.deepEqual(second.edits, first.edits);
});

test('W8 model: the picture before the edit is not "improved": no edit found, nothing returned', { skip, timeout: 600_000 }, async (t) => {
  const found = unfilter(await way.probe(inputOf(picture('original'))));
  t.diagnostic(found.evidence[0]!);
  assert.equal(found.state, 'NO_DETERMINISTIC_OUTCOME');
  assert.equal(found.output, undefined);
  assert.equal(found.edits, undefined);
});

// The detector of generated pictures (Deckard618/imdet pe_tiny), on two generated pictures from Wikimedia Commons
// (public domain there: "Rent-A-Hitman.com, Your Point & Click Solution!.jpg" and "An angry man with an empty plate,
// hungry.jpg") and on the two photographs of the pair. Its value is a sign in `edits`, never a verdict.
const detectorPresent = present && existsSync(join(dir, 'app', MODELS.detector.file)) && existsSync(join(dir, 'test', 'generated-1.rgba'));
if (present && !detectorPresent && process.env.FISHIFRY_W8_REQUIRED === '1') throw new Error(`W8's detector is not in ${dir}: run projects/fishifry/fetch-w8 again`);
const skipDetector = detectorPresent ? false : `W8's detector and its pictures are not in ${dir}; run projects/fishifry/fetch-w8`;
const unAi = (findings: Finding[]): Finding => findings.find((f) => f.operation === 'un-ai')!;
/** The detector's value for the edited photograph of the pair, when its pixels are the measured ones. Measured on the Sprite, 2026-12-27. */
const MODIFIED_VALUE = '0.0961';

test('W8 detector: two generated pictures carry signs of full generation, named in edits; nothing is returned; the same twice', { skip: skipDetector, timeout: 600_000 }, async (t) => {
  for (const name of ['generated-1', 'generated-2']) {
    const raster = picture(name);
    const first = unAi(await way.probe(inputOf(raster)));
    t.diagnostic(`${name}: ${first.edits?.[0]?.measure ?? first.condition}`);
    assert.equal(first.state, 'NO_DETERMINISTIC_OUTCOME');
    assert.equal(first.output, undefined);
    assert.equal(first.basis, undefined);
    assert.equal(first.edits?.length, 1);
    assert.match(first.edits![0]!.kind, /signs of full generation \(a score, not proof\)/);
    assert.match(first.condition, /a sign, not proof/);
    assert.deepEqual(unAi(await way.probe(inputOf(raster))), first);
  }
});

test('W8 detector: the two photographs of the pair carry no sign it counts, and the finding says that is not proof', { skip: skipDetector, timeout: 600_000 }, async (t) => {
  const models = await openModels(assets);
  const values: Record<string, number> = {};
  try {
    for (const name of ['original', 'modified']) values[name] = await readGeneration(picture(name), models);
  } finally {
    await models.release();
  }
  t.diagnostic(`the detector's value: before the edit ${values.original}, edited ${values.modified}`);
  assert.ok(values.original! < SIGN_FROM && values.modified! < SIGN_FROM);
  if (hash(picture('modified').data) === PAIR.modified) assert.equal(values.modified!.toFixed(4), MODIFIED_VALUE);
  const found = unAi(await way.probe(inputOf(picture('original'))));
  assert.equal(found.state, 'NO_DETERMINISTIC_OUTCOME');
  assert.equal(found.edits, undefined);
  assert.equal(found.output, undefined);
  assert.match(found.condition, /not proof that it is a photograph/);
});
