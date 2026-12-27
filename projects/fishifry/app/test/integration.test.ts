// The fixed files of test/e2e/fixtures.ts through the real registry and the real gate: the verdict per operation
// and the bytes returned. No way is named as "all the ways": the registry decides which are asked, so this file
// stays true when another way is registered. Nothing is random and no clock is read.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inflateSync } from 'node:zlib';
import { consider } from '../src/core/considered.ts';
import { gate, registeredWays } from '../src/core/gate.ts';
import { fromBytes } from '../src/core/input.ts';
import type { Finding, GateResult, MediaInput, State, Verdict } from '../src/core/types.ts';
import { itemsOfSet } from '../src/ui/flow.ts';
import {
  DEPTH_JPEG, DNG_COLOUR, DNG_HEIGHT, DNG_WIDTH, EMBEDDED_ORIGINAL, EXPORT_EARLIER, EXPORT_EDITED, EXPORT_FOLDER,
  MOSAIC_DNG, NOT_MEDIA, PLAIN_JPEG, PLAIN_MP4, SINGLE, hugeMp4,
} from './e2e/fixtures.ts';

const STATES: readonly State[] = ['DETERMINISTIC_COMPLIANCE', 'DETERMINISTIC_VIOLATION', 'NO_DETERMINISTIC_OUTCOME', 'INVALID_INPUT'];

/** What F-0010 asks of every answer, whatever the file. */
function checkAnswer(result: GateResult): void {
  for (const verdict of [result.unfilter, result.unAi]) {
    assert.ok(STATES.includes(verdict.state));
    assert.ok(verdict.deciding.length > 0, 'a verdict names the findings that decide it');
    for (const finding of verdict.deciding) {
      assert.equal(finding.state, verdict.state);
      assert.equal(finding.operation, verdict.operation);
      assert.ok(verdict.findings.includes(finding));
      assert.ok(finding.condition.length > 0);
    }
    for (const finding of verdict.findings) {
      // Never an output without DETERMINISTIC_COMPLIANCE; a refusal names what would settle it and who holds it.
      if (finding.state !== 'DETERMINISTIC_COMPLIANCE') {
        assert.equal(finding.output, undefined);
        assert.equal(finding.deviceOutput, undefined);
      }
      if (finding.state === 'NO_DETERMINISTIC_OUTCOME') {
        assert.ok((finding.requirement ?? '').length > 0, `${finding.way} names what would settle it`);
      }
      // Never a score (M4): no finding states a likelihood.
      assert.doesNotMatch(`${finding.condition} ${finding.evidence.join(' ')}`, /\d\s?%|\bprobab|\blikel|\bconfidence\b/i);
    }
    // Way order.
    const order = verdict.findings.map((finding) => result.probed.indexOf(finding.way)).filter((at) => at >= 0);
    assert.deepEqual(order, [...order].sort((a, b) => a - b));
  }
  // Every way asked is in the considered record, and so is every way of the partition.
  const considered = consider(result).map((entry) => entry.way);
  for (const id of [...result.probed, 'W1', 'W2', 'W3', 'W4', 'W5', 'W6', 'W7', 'W8', 'W9', 'W10']) assert.ok(considered.includes(id), `${id} is shown`);
}

function decidingOf(verdict: Verdict, way: string): Finding {
  const finding = verdict.deciding.find((candidate) => candidate.way === way);
  assert.ok(finding, `way ${way} is among the deciding findings`);
  return finding;
}

function unpng(png: Uint8Array): { width: number; height: number; rgb: number[] } {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const idat: Uint8Array[] = [];
  let width = 0;
  let height = 0;
  for (let at = 8; at < png.length; ) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...png.subarray(at + 4, at + 8));
    if (type === 'IHDR') {
      width = view.getUint32(at + 8);
      height = view.getUint32(at + 12);
      assert.deepEqual([...png.subarray(at + 16, at + 21)], [8, 2, 0, 0, 0]);
    }
    if (type === 'IDAT') idat.push(png.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const rgb: number[] = [];
  for (let y = 0; y < height; y += 1) {
    assert.equal(raw[y * (1 + width * 3)], 0, 'filter type 0 on every line');
    for (let x = 0; x < width * 3; x += 1) rgb.push(raw[y * (1 + width * 3) + 1 + x] as number);
  }
  return { width, height, rgb };
}

/** The sRGB transfer function, written out here and not taken from the way under test. */
function srgb8(sample16: number): number {
  const linear = sample16 / 65535;
  const encoded = linear <= 0.0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - 0.055;
  return Math.round(encoded * 255);
}

test('the registry is what the gate asks: ways with modules, in way order, each known to the considered record', () => {
  const ids = registeredWays().map((way) => way.id);
  for (const id of ['W1', 'W2', 'W4', 'W6']) assert.ok(ids.includes(id), `${id} is registered`);
  assert.deepEqual(ids, [...ids].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1))));
});

test('a JPEG with a Dynamic Depth "Original" item: unfilter returns that picture byte for byte (W2)', async () => {
  const result = await gate(fromBytes('portrait.jpg', DEPTH_JPEG));
  checkAnswer(result);
  assert.equal(result.container?.format, 'jpeg');
  assert.equal(result.unfilter.state, 'DETERMINISTIC_COMPLIANCE');
  const returned = decidingOf(result.unfilter, 'W2');
  assert.deepEqual(returned.output?.bytes, EMBEDDED_ORIGINAL);
  assert.equal(returned.output?.mime, 'image/jpeg');
  // The earlier picture is the embedded one, never the file relabelled (M2).
  assert.notDeepEqual(returned.output?.bytes, DEPTH_JPEG);
  assert.match(returned.evidence.join('\n'), /Original/);
  // Un-AI: the record says nothing of a trained model, and W2 does not claim it.
  assert.notEqual(result.unAi.state, 'DETERMINISTIC_COMPLIANCE');
  assert.equal(result.unAi.findings.find((finding) => finding.way === 'W2')?.state, 'NO_DETERMINISTIC_OUTCOME');
});

test('a DNG holding a sensor mosaic: unfilter returns the developed picture, the same bytes every time (W4)', async () => {
  const result = await gate(fromBytes('shot.dng', MOSAIC_DNG));
  checkAnswer(result);
  assert.equal(result.container?.format, 'dng');
  assert.equal(result.unfilter.state, 'DETERMINISTIC_COMPLIANCE');
  const developed = decidingOf(result.unfilter, 'W4');
  assert.equal(developed.output?.mime, 'image/png');
  const picture = unpng(developed.output?.bytes as Uint8Array);
  assert.equal(picture.width, DNG_WIDTH);
  assert.equal(picture.height, DNG_HEIGHT);
  const pixel = DNG_COLOUR.map(srgb8);
  assert.deepEqual(picture.rgb, Array.from({ length: DNG_WIDTH * DNG_HEIGHT }, () => pixel).flat());
  // Not the file's own rendered preview (10, 20, 30), and not the DNG relabelled.
  assert.notDeepEqual(picture.rgb.slice(0, 3), [10, 20, 30]);
  const again = await gate(fromBytes('shot.dng', MOSAIC_DNG));
  assert.deepEqual(decidingOf(again.unfilter, 'W4').output?.bytes, developed.output?.bytes);
  // Un-AI for a picked DNG: W4 does not claim what happened before the file was written.
  assert.equal(result.unAi.findings.find((finding) => finding.way === 'W4')?.state, 'NO_DETERMINISTIC_OUTCOME');
});

test('a plain JPEG and a plain MP4: NO_DETERMINISTIC_OUTCOME for both operations, nothing returned', async () => {
  for (const [name, bytes, format] of [['plain.jpg', PLAIN_JPEG, 'jpeg'], ['clip.mp4', PLAIN_MP4, 'mp4']] as const) {
    const result = await gate(fromBytes(name, bytes));
    checkAnswer(result);
    assert.equal(result.container?.format, format);
    for (const verdict of [result.unfilter, result.unAi]) {
      assert.equal(verdict.state, 'NO_DETERMINISTIC_OUTCOME', `${name}, ${verdict.operation}`);
      for (const finding of verdict.findings) assert.equal(finding.output, undefined);
    }
  }
});

test('a file that is not a picture or video: INVALID_INPUT for both operations, and no way is asked', async () => {
  const result = await gate(fromBytes('notes.txt', NOT_MEDIA));
  checkAnswer(result);
  assert.equal(result.container, undefined);
  assert.deepEqual(result.probed, []);
  for (const verdict of [result.unfilter, result.unAi]) {
    assert.equal(verdict.state, 'INVALID_INPUT');
    assert.equal(verdict.deciding[0]?.way, 'gate');
  }
  for (const entry of consider(result)) assert.ok(entry.standing === 'not-asked' || entry.standing === 'closed');
});

function picked(folder: Readonly<Record<string, Uint8Array>>) {
  return Object.entries(folder).map(([path, bytes]) => ({
    name: path.slice(path.lastIndexOf('/') + 1),
    size: bytes.length,
    webkitRelativePath: path,
    slice: (start?: number, end?: number) => new Blob([bytes as BlobPart]).slice(start, end),
  }));
}

test('an export folder: the edit pair is described and, as shipped, not returned (W6 names what is missing)', async () => {
  const items = itemsOfSet(picked(EXPORT_FOLDER));
  assert.deepEqual(items.map((item) => item.path), Object.keys(EXPORT_FOLDER).sort());
  const answers = new Map<string, GateResult>();
  for (const item of items) {
    const result = await gate(item.input());
    checkAnswer(result);
    answers.set(item.path, result);
  }

  const edited = answers.get(EXPORT_EDITED) as GateResult;
  for (const verdict of [edited.unfilter, edited.unAi]) {
    assert.equal(verdict.state, 'NO_DETERMINISTIC_OUTCOME');
    const said = decidingOf(verdict, 'W6');
    assert.match(said.condition, /edited copy/);
    assert.match(said.condition, /"IMG_0001\.jpg"/);
    assert.match(said.condition, /names alone do not prove which came first/);
    assert.match(said.requirement ?? '', /Google holds that/);
    assert.match(said.evidence.join('\n'), /supplemental-metadata\.json/);
    for (const finding of verdict.findings) assert.equal(finding.output, undefined);
  }
  const earlier = answers.get(EXPORT_EARLIER) as GateResult;
  assert.equal(earlier.unfilter.state, 'NO_DETERMINISTIC_OUTCOME');
  assert.match(decidingOf(earlier.unfilter, 'W6').condition, /as it was before the edit/);

  // A file with the same name in another folder is not paired; records and pages are not pictures.
  const other = answers.get('Takeout/Google Photos/Photos from 2023/IMG_0001.jpg') as GateResult;
  assert.equal(other.unfilter.findings.some((finding) => finding.way === 'W6'), false);
  assert.equal(consider(other, { withExportSet: true }).find((entry) => entry.way === 'W6')?.standing, 'nothing-for-this-file');
  for (const path of ['Takeout/archive_browser.html', 'Takeout/Google Photos/Photos from 2024/IMG_0001.jpg.supplemental-metadata.json']) {
    assert.equal(answers.get(path)?.unfilter.state, 'INVALID_INPUT');
    assert.equal(answers.get(path)?.unAi.state, 'INVALID_INPUT');
  }
});

test('the single fixtures are the ones the end-to-end run feeds, and each gives the same answer twice', async () => {
  assert.deepEqual(Object.keys(SINGLE).sort(), ['clip.mp4', 'notes.txt', 'plain.jpg', 'portrait.jpg', 'shot.dng']);
  for (const [name, bytes] of Object.entries(SINGLE)) {
    const first = await gate(fromBytes(name, bytes));
    const second = await gate(fromBytes(name, bytes));
    assert.deepEqual(first, second, name);
  }
});

test('a video of 3 GiB is answered from a few small ranges: no way reads the media data', async () => {
  const video = hugeMp4(3 * 2 ** 30);
  const input: MediaInput = { name: 'long.mp4', size: video.size, read: video.read };
  const result = await gate(input);
  checkAnswer(result);
  assert.equal(result.container?.format, 'mp4');
  assert.equal(result.unfilter.state, 'NO_DETERMINISTIC_OUTCOME');
  assert.equal(result.unAi.state, 'NO_DETERMINISTIC_OUTCOME');
  // The movie box at the far end was found and read: the structure is reported, not guessed.
  assert.match(result.unfilter.findings.map((finding) => finding.evidence.join('\n')).join('\n'), /movie tracks: 1 \(vide x1\)/);
  const largest = Math.max(...video.reads.map((range) => range.length));
  const total = video.reads.reduce((sum, range) => sum + range.length, 0);
  assert.ok(largest <= 8 * 1024 * 1024, `largest single read: ${largest} bytes`);
  assert.ok(total <= 32 * 1024 * 1024, `bytes read in all: ${total}`);
});
