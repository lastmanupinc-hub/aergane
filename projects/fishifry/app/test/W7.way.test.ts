// W7 through the gate, as the app runs it. The file's bytes are a PNG written by fishifry's own fixed encoder (or
// the chunk headers of a WebP, JPEG or MP4); the decoded picture is handed over the way the platform does, as
// `input.pixels`. Nothing is read from disk and nothing is random.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gate } from '../src/core/gate.ts';
import { fromBytes } from '../src/core/input.ts';
import { encodeRaster, pngText } from '../src/core/png.ts';
import { REVERSAL_MIME, reversalFault, reversalStatement } from '../src/core/reversal.ts';
import type { Finding, MediaInput, Raster } from '../src/core/types.ts';
import { METHOD, way } from '../src/ways/W7/index.ts';
import { closeness, decodePng, edit, photo, sha256, withChunk } from './W7.kit.ts';

function picture(name: string, bytes: Uint8Array, raster?: Raster): MediaInput {
  const input = fromBytes(name, bytes);
  if (raster !== undefined) input.pixels = async () => raster;
  return input;
}

const asPng = (raster: Raster): MediaInput => picture('received.png', encodeRaster(raster), raster);

async function probe(input: MediaInput): Promise<{ unfilter: Finding; unAi: Finding; state: string }> {
  const result = await gate(input, [way]);
  assert.deepEqual(result.probed, ['W7']);
  const unfilter = result.unfilter.findings.find((f) => f.way === 'W7');
  const unAi = result.unAi.findings.find((f) => f.way === 'W7');
  assert.ok(unfilter && unAi, 'W7 gives one finding for each operation');
  return { unfilter, unAi, state: result.unfilter.state };
}

function refused(finding: Finding): void {
  assert.equal(finding.state, 'NO_DETERMINISTIC_OUTCOME');
  assert.equal(finding.output, undefined);
  assert.equal(finding.basis, undefined);
  assert.ok(finding.evidence.length > 0);
  assert.ok(finding.requirement !== undefined && finding.requirement.length > 0);
}

const ascii = (text: string): number[] => Array.from(text, (c) => c.charCodeAt(0));
const le32 = (n: number): number[] => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >> 24) & 255];
const webp = (...chunks: number[][]): Uint8Array => {
  const body = chunks.flat();
  return Uint8Array.from([...ascii('RIFF'), ...le32(4 + body.length), ...ascii('WEBP'), ...body]);
};
const chunk = (type: string, body: number[]): number[] => [...ascii(type), ...le32(body.length), ...body, ...(body.length % 2 ? [0] : [])];

const before = photo();
const edited = edit(before, (v) => 128 + 1.3 * (v - 128));

test('an edited picture stored without loss: the edit is named, reversed, and returned as an estimate the gate accepts', async () => {
  const { unfilter, unAi, state } = await probe(asPng(edited));
  assert.equal(state, 'DETERMINISTIC_COMPLIANCE');
  assert.equal(unfilter.state, 'DETERMINISTIC_COMPLIANCE');
  assert.equal(unfilter.basis, 'reversal');
  assert.deepEqual(unfilter.method, METHOD);
  assert.equal(METHOD.weights, undefined); // no model
  assert.deepEqual(unfilter.edits?.map((e) => e.kind), ['tone: contrast x1.300 about level 128']);
  assert.deepEqual(unfilter.edits?.map((e) => e.where), ['the whole picture, every colour channel']);
  assert.match(unfilter.condition, /an estimate of the picture before, not the original/);

  const output = unfilter.output;
  assert.ok(output !== undefined && unfilter.edits !== undefined);
  assert.equal(output.mime, REVERSAL_MIME);
  assert.match(output.note, /estimate/);
  assert.equal(reversalFault(output, METHOD, unfilter.edits), undefined);
  const description = pngText(output.bytes).find((field) => field.keyword === 'Description')?.text;
  assert.equal(description, reversalStatement(METHOD, unfilter.edits));

  // How close: the pixels of the returned file against the raster before the edit.
  const returned = decodePng(output.bytes);
  const all = closeness(returned, before);
  const was = closeness(edited, before);
  assert.equal(closeness(returned, before, (i) => edited.data[i]! > 0 && edited.data[i]! < 255).equal, 1);
  assert.ok(all.equal > 0.99 && all.psnr > was.psnr + 15, `equal ${all.equal}, ${all.psnr.toFixed(1)} dB against ${was.psnr.toFixed(1)} dB`);

  refused(unAi);
  assert.match(unAi.evidence.join(' '), /W7\.un-ai\.test\.ts/);
});

test('an unedited picture: nothing is returned, and the finding does not call it unedited', async () => {
  const { unfilter, unAi, state } = await probe(asPng(before));
  assert.equal(state, 'NO_DETERMINISTIC_OUTCOME');
  refused(unfilter);
  assert.equal(unfilter.edits, undefined);
  assert.match(unfilter.condition, /found no edit .* not proof that the picture is unedited/);
  refused(unAi);
});

test('the same file gives the same bytes', async () => {
  const one = (await probe(asPng(edited))).unfilter.output;
  const two = (await probe(asPng({ width: edited.width, height: edited.height, data: new Uint8ClampedArray(edited.data) }))).unfilter.output;
  assert.ok(one !== undefined && two !== undefined);
  assert.deepEqual(one.bytes, two.bytes);
  // Across runs and engines: what W7 itself computes is pinned (the reversed pixels, and the words of its edits).
  // The file around them is written by the core's fixed encoder, pinned in the core's own tests.
  const again = await probe(asPng(edited));
  assert.equal(sha256(new Uint8Array(decodePng(one.bytes).data)), '2300f20262485522eb71ccaff5d8c00700980ff80894764973ab91e355299bb7');
  assert.equal(sha256(new TextEncoder().encode(JSON.stringify(again.unfilter.edits))), 'f5902fdf977e3512f4151b0c4fd051f3436456fd2cc3398ec7bd69cafe29458a');
});

test('two edits one after the other (gain x1.1, then contrast x1.2): the last applied is found first, both are undone', async () => {
  const start = photo(128, 128, 12345, 60, 100);
  const twice = edit(edit(start, (v) => 1.1 * v), (v) => 128 + 1.2 * (v - 128));
  const { unfilter } = await probe(asPng(twice));
  assert.deepEqual(unfilter.edits?.map((e) => e.kind), [
    'tone: contrast x1.200 about level 128',
    'tone: gain x1.100 (brightness, exposure, levels or a channel gain)',
  ]);
  assert.ok(unfilter.output !== undefined);
  assert.equal(closeness(decodePng(unfilter.output.bytes), start).equal, 1);
});

test('no decoder, or a decoder that refuses: W7 says so and returns nothing', async () => {
  const none = await probe(picture('received.png', encodeRaster(edited)));
  refused(none.unfilter);
  assert.match(none.unfilter.condition, /no decoder/);

  const input = picture('received.png', encodeRaster(edited));
  input.pixels = async () => {
    throw Object.assign(new Error('the picture is 9000 x 9000'), { code: 'TOO_LARGE' });
  };
  const large = await probe(input);
  refused(large.unfilter);
  assert.match(large.unfilter.condition, /9000 x 9000/);
  assert.ok(large.unfilter.evidence.includes('refusal of the pixel source: TOO_LARGE'));

  const broken = picture('received.png', encodeRaster(edited));
  broken.pixels = async () => ({ width: 3, height: 3, data: new Uint8ClampedArray(5) });
  refused((await probe(broken)).unfilter);
});

test('a format that stores with loss: W7 does not look for a tone edit, and says what would let it', async () => {
  const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 1, 0xff, 0xd9]);
  const { unfilter } = await probe(picture('received.jpg', jpeg, edited));
  refused(unfilter);
  assert.match(unfilter.condition, /did not look for a tone edit or an upscale in this file: JPEG stores its pixels with loss/);
  assert.match(unfilter.requirement ?? '', /stored without loss after its edits/);

  const lossy = await probe(picture('received.webp', webp(chunk('VP8 ', [0, 0, 0, 0])), edited));
  refused(lossy.unfilter);
  assert.match(lossy.unfilter.condition, /with loss \(VP8\)/);
});

test('a file whose decoder converts the samples: the conversion is not named as an edit', async () => {
  const png = encodeRaster(edited);
  const gamma = withChunk(png, 'gAMA', Uint8Array.from([0, 0, 0xb1, 0x8f]));
  const stated = withChunk(gamma, 'sRGB', Uint8Array.from([0]));
  const profile = withChunk(png, 'iCCP', Uint8Array.from([...ascii('p'), 0, 0, 1, 2, 3]));

  const a = await probe(picture('gamma.png', gamma, edited));
  refused(a.unfilter);
  assert.match(a.unfilter.condition, /gAMA/);
  const b = await probe(picture('profile.png', profile, edited));
  refused(b.unfilter);
  assert.match(b.unfilter.condition, /iCCP/);
  const c = await probe(picture('srgb.png', stated, edited));
  assert.equal(c.unfilter.state, 'DETERMINISTIC_COMPLIANCE');
  assert.match(c.unfilter.evidence.join(' '), /stated as sRGB/);

  const icc = webp(chunk('VP8X', [0x20, 0, 0, 0, 127, 0, 0, 127, 0, 0]), chunk('ICCP', [1, 2, 3, 4]), chunk('VP8L', [0x2f, 0, 0, 0, 0]));
  const d = await probe(picture('profile.webp', icc, edited));
  refused(d.unfilter);
  assert.match(d.unfilter.condition, /colour profile/);
});

test('a WebP stored without loss is read like a PNG', async () => {
  const { unfilter } = await probe(picture('received.webp', webp(chunk('VP8L', [0x2f, 0, 0, 0, 0])), edited));
  assert.equal(unfilter.state, 'DETERMINISTIC_COMPLIANCE');
  assert.match(unfilter.evidence.join(' '), /WebP without loss \(VP8L\)/);
});

test('a video: nothing is measured, and both findings say what is missing', async () => {
  const mp4 = Uint8Array.from([0, 0, 0, 20, ...ascii('ftyp'), ...ascii('isom'), 0, 0, 0, 0, ...ascii('mp42'), 0, 0, 0, 9, ...ascii('free'), 7]);
  let asked = 0;
  const input = picture('received.mp4', mp4);
  input.pixels = async () => {
    asked += 1;
    return edited;
  };
  const { unfilter, unAi } = await probe(input);
  refused(unfilter);
  refused(unAi);
  assert.equal(asked, 0);
  assert.match(unfilter.condition, /no frame source/);
  assert.match(unfilter.requirement ?? '', /frame source and a fixed video encoder/);
});
