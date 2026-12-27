// Inputs and file names. Fixed bytes only.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromBlob, fromBytes } from '../src/core/input.ts';
import { outputName } from '../src/core/name.ts';

const BYTES = Uint8Array.from([10, 11, 12, 13, 14, 15, 16, 17]);

test('fromBytes reads ranges and clamps at both ends', async () => {
  const input = fromBytes('a.bin', BYTES);
  assert.equal(input.size, 8);
  assert.deepEqual(Array.from(await input.read(0, 3)), [10, 11, 12]);
  assert.deepEqual(Array.from(await input.read(6, 10)), [16, 17]);
  assert.deepEqual(Array.from(await input.read(8, 4)), []);
  assert.deepEqual(Array.from(await input.read(-3, 2)), [10, 11]);
  assert.deepEqual(Array.from(await input.read(2, 0)), []);
});

test('fromBlob reads the same ranges as fromBytes', async () => {
  const blob = fromBlob('a.bin', new Blob([BYTES]));
  const bytes = fromBytes('a.bin', BYTES);
  assert.equal(blob.size, bytes.size);
  for (const [offset, length] of [[0, 3], [6, 10], [8, 4], [-3, 2], [2, 0], [3, 5]] as const) {
    assert.deepEqual(Array.from(await blob.read(offset, length)), Array.from(await bytes.read(offset, length)));
  }
});

test('a returned original is named after its source, its way and its type', () => {
  assert.equal(outputName('holiday.jpg', 'W2', 'image/jpeg'), 'holiday.fishifry-W2.jpg');
  assert.equal(outputName('clip.final.MOV', 'W1', 'video/quicktime'), 'clip.final.fishifry-W1.mov');
  assert.equal(outputName('my photo (1).heic', 'W1', 'image/heic'), 'my_photo_1_.fishifry-W1.heic');
  assert.equal(outputName('noextension', 'W5', 'application/octet-stream'), 'noextension.fishifry-W5.bin');
  assert.equal(outputName('.jpg', 'W2', 'image/png'), 'file.fishifry-W2.png');
});
