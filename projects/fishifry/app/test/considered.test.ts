// The "considered" record (F-0009, under F-0010's meaning): every way of the partition, and where it stands for
// one answered file. A record beside the verdicts: these tests also hold it to never changing or deciding one.
// W7 to W10 are the ways for a photo somebody else sent; none of them is closed.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { catalogue, consider, wayLabel } from '../src/core/considered.ts';
import { gate, registeredWays } from '../src/core/gate.ts';
import { fromBytes } from '../src/core/input.ts';
import { reversalOutput } from '../src/core/reversal.ts';
import type { EditFound, Finding, Method, Raster, Way } from '../src/core/types.ts';
import { DEPTH_JPEG, MOSAIC_DNG, NOT_MEDIA, PLAIN_JPEG, PLAIN_MP4 } from './e2e/fixtures.ts';

const PARTITION = ['W1', 'W2', 'W3', 'W4', 'W5', 'W6', 'W7', 'W8', 'W9', 'W10'];
/** The ways for a received photo with no original in reach (F-0010). */
const RECEIVED = ['W7', 'W8', 'W9', 'W10'];

function standings(list: ReturnType<typeof consider>): Record<string, string> {
  return Object.fromEntries(list.map((entry) => [entry.way, entry.standing]));
}

test('the catalogue is the ten ways of the partition, in order, each with a short name and a title', () => {
  const ways = catalogue();
  assert.deepEqual(ways.map((entry) => entry.way), PARTITION);
  for (const entry of ways) {
    assert.ok(entry.name.length > 0);
    assert.ok(entry.title.startsWith(`${entry.name}: `), entry.way);
  }
  assert.equal(new Set(ways.map((entry) => entry.name)).size, PARTITION.length);
});

test('every registered way is known to the catalogue, so its findings are labelled in words', () => {
  const known = catalogue().map((entry) => entry.way);
  for (const way of registeredWays()) {
    assert.ok(known.includes(way.id), `${way.id} is in the catalogue`);
    assert.match(wayLabel(way.id), new RegExp(`^Way ${way.id}: .+`));
  }
  assert.equal(wayLabel('W2'), 'Way W2: embedded original');
  assert.equal(wayLabel('W5'), 'Way W5: provenance verdict');
  assert.equal(wayLabel('W7'), 'Way W7: blind reversal');
  assert.equal(wayLabel('W8'), 'Way W8: learned reversal');
  assert.equal(wayLabel('W9'), 'Way W9: earlier copy elsewhere');
  assert.equal(wayLabel('W10'), 'Way W10: generator\'s mark');
  assert.equal(wayLabel('W11'), 'Way W11');
  assert.equal(wayLabel('gate'), 'fishifry');
});

test('all ten ways are shown for every kind of answer, in way order, each with its reason', async () => {
  for (const [name, bytes] of [['plain.jpg', PLAIN_JPEG], ['portrait.jpg', DEPTH_JPEG], ['shot.dng', MOSAIC_DNG], ['clip.mp4', PLAIN_MP4], ['notes.txt', NOT_MEDIA]] as const) {
    const result = await gate(fromBytes(name, bytes));
    const list = consider(result);
    assert.deepEqual(list.map((entry) => entry.way), PARTITION, name);
    for (const entry of list) {
      assert.ok(entry.why.length > 0, `${name} ${entry.way}`);
      assert.equal('state' in entry, false);
      assert.equal('operation' in entry, false);
      if (entry.standing === 'closed') {
        assert.ok((entry.requirement ?? '').length > 0, `${entry.way} names what would open it`);
        assert.ok((entry.source ?? '').length > 0);
      }
      // A way stands as "answered" exactly when it has findings under the verdicts.
      const spoke = [...result.unfilter.findings, ...result.unAi.findings].some((finding) => finding.way === entry.way);
      assert.equal(entry.standing === 'answered', spoke, `${name} ${entry.way}`);
    }
    // W3 has no module: closed for every file, with the proof named. W7 to W10 are never closed (F-0010).
    const by = standings(list);
    assert.equal(by['W3'], 'closed');
    for (const id of RECEIVED) assert.notEqual(by[id], 'closed', `${name} ${id}`);
  }
});

test('where the ways stand for the fixed files, as shipped', async () => {
  const jpeg = standings(consider(await gate(fromBytes('plain.jpg', PLAIN_JPEG))));
  assert.equal(jpeg['W1'], 'answered');
  assert.equal(jpeg['W2'], 'answered');
  assert.equal(jpeg['W4'], 'nothing-for-this-file');
  assert.equal(jpeg['W6'], 'nothing-for-this-file');

  const dng = standings(consider(await gate(fromBytes('shot.dng', MOSAIC_DNG))));
  assert.equal(dng['W4'], 'answered');

  const video = await gate(fromBytes('clip.mp4', PLAIN_MP4));
  const w4 = consider(video).find((entry) => entry.way === 'W4');
  assert.equal(w4?.standing, 'closed');
  assert.match(w4?.source ?? '', /W4/);
  // On a device the reason is that device's; with none it is both.
  const android = consider(video, { platform: 'android' }).find((entry) => entry.way === 'W4');
  const ios = consider(video, { platform: 'ios' }).find((entry) => entry.way === 'W4');
  assert.notEqual(android?.why, ios?.why);
  assert.equal(w4?.why, `${android?.why} ${ios?.why}`);

  const text = standings(consider(await gate(fromBytes('notes.txt', NOT_MEDIA))));
  for (const id of ['W1', 'W2', 'W4', 'W5', 'W6', ...RECEIVED]) assert.equal(text[id], 'not-asked', id);
});

const METHOD: Method = { name: 'fixed method', version: '1' };
const EDITS: EditFound[] = [{ kind: 'tone curve', where: 'the whole picture', measure: 'gain 1.2 on every channel' }];
const RASTER: Raster = { width: 2, height: 1, data: Uint8ClampedArray.from([10, 20, 30, 255, 40, 50, 60, 255]) };

function reversal(way: string): Finding {
  return {
    way, operation: 'unfilter', state: 'DETERMINISTIC_COMPLIANCE', condition: 'An edit was found and reversed.',
    evidence: ['measured'], basis: 'reversal', edits: EDITS, method: METHOD, output: reversalOutput(RASTER, METHOD, EDITS),
  };
}

test('W7 to W10 stand by the registry alone: never closed, "not in this build" with what the way would do, "answered" once asked', async () => {
  const input = fromBytes('plain.jpg', PLAIN_JPEG);
  const others = registeredWays().filter((way) => !RECEIVED.includes(way.id));

  const without = consider(await gate(input, others));
  for (const id of RECEIVED) {
    const entry = without.find((candidate) => candidate.way === id);
    assert.equal(entry?.standing, 'not-in-this-build', id);
    assert.match(entry?.why ?? '', /^This build of fishifry has no module for this way, so it was not asked\. \S/, id);
    assert.equal(entry?.requirement, undefined, id);
    assert.equal(entry?.source, undefined, id);
  }
  // What W7 and W8 would return is an estimate, and the record says so before either is in the build.
  for (const id of ['W7', 'W8']) {
    const why = without.find((candidate) => candidate.way === id)?.why ?? '';
    assert.match(why, /from the file alone/, id);
    assert.match(why, /an estimate, shown as "Reversed \(estimate\)"/, id);
    assert.match(why, /never called the original/, id);
  }
  assert.match(without.find((candidate) => candidate.way === 'W9')?.why ?? '', /search service.*leave the device/);
  assert.match(without.find((candidate) => candidate.way === 'W10')?.why ?? '', /no mark found proves nothing/);
  // None of them says the superseded limits: that an original must exist, or that an estimate is never returned.
  for (const entry of without) {
    if (RECEIVED.includes(entry.way)) assert.doesNotMatch(entry.why, /never returns|must exist|only when/i, entry.way);
  }

  // Asked, each stands by what it said. A reversal is an answer like any other; the record does not judge it.
  const w7: Way = { id: 'W7', probe: async () => [reversal('W7')] };
  const w8: Way = { id: 'W8', probe: async () => [] };
  const w10: Way = { id: 'W10', probe: async () => [{ way: 'W10', operation: 'un-ai', state: 'NO_DETERMINISTIC_OUTCOME', condition: 'No mark was found.', evidence: [], requirement: 'A mark. The generating tool holds it.' }] };
  const result = await gate(input, [...others, w10, w8, w7]);
  assert.equal(result.unfilter.state, 'DETERMINISTIC_COMPLIANCE');
  const withThem = consider(result);
  assert.deepEqual(withThem.map((entry) => entry.way), PARTITION);
  const by = standings(withThem);
  assert.equal(by['W7'], 'answered');
  assert.equal(by['W8'], 'nothing-for-this-file');
  assert.equal(by['W9'], 'not-in-this-build');
  assert.equal(by['W10'], 'answered');
  for (const entry of withThem) {
    if (RECEIVED.includes(entry.way)) assert.equal(entry.title, without.find((candidate) => candidate.way === entry.way)?.title);
  }
});

test('a way that measures pixels and is silent for a video says why: no frame of a video is handed to a way', async () => {
  const silent = RECEIVED.map((id): Way => ({ id, probe: async () => [] }));
  const video = consider(await gate(fromBytes('clip.mp4', PLAIN_MP4), silent));
  for (const id of ['W7', 'W8', 'W10']) {
    const entry = video.find((candidate) => candidate.way === id);
    assert.equal(entry?.standing, 'nothing-for-this-file', id);
    assert.match(entry?.why ?? '', /no frame of a video is handed to a way/, id);
  }
  assert.doesNotMatch(video.find((candidate) => candidate.way === 'W9')?.why ?? '', /frame/);
  const picture = consider(await gate(fromBytes('plain.jpg', PLAIN_JPEG), silent));
  for (const id of RECEIVED) {
    assert.equal(picture.find((candidate) => candidate.way === id)?.why, 'The way was asked and returned no finding for this file.', id);
  }
});

test('W6 says why it was silent: chosen alone, or a name that follows no known naming', async () => {
  const result = await gate(fromBytes('plain.jpg', PLAIN_JPEG));
  const alone = consider(result).find((entry) => entry.way === 'W6');
  const inSet = consider(result, { withExportSet: true }).find((entry) => entry.way === 'W6');
  assert.match(alone?.why ?? '', /chosen alone/);
  assert.match(inSet?.why ?? '', /follows none of the export namings/);
  assert.match(inSet?.why ?? '', /-edited/);
});

test('W5 stands by the registry alone: "not in this build" until it is asked, "answered" once it is, with no change here', async () => {
  const input = fromBytes('plain.jpg', PLAIN_JPEG);
  const registered = registeredWays();
  const without = registered.filter((way) => way.id !== 'W5');
  const before = consider(await gate(input, without)).find((entry) => entry.way === 'W5');
  assert.equal(before?.standing, 'not-in-this-build');
  assert.equal(before?.name, 'provenance verdict');
  assert.match(before?.title ?? '', /^provenance verdict: /);

  const said: Finding = {
    way: 'W5', operation: 'un-ai', state: 'NO_DETERMINISTIC_OUTCOME',
    condition: 'The file carries no content credentials.', evidence: [], requirement: 'A signed record. The maker of the file holds it.',
  };
  const w5: Way = { id: 'W5', probe: async () => [said] };
  const result = await gate(input, [...without, w5]);
  const after = consider(result).find((entry) => entry.way === 'W5');
  assert.equal(after?.standing, 'answered');
  assert.equal(after?.title, before?.title);
  assert.deepEqual(consider(result).map((entry) => entry.way), PARTITION);

  const silent: Way = { id: 'W5', probe: async () => [] };
  assert.equal(consider(await gate(input, [...without, silent])).find((entry) => entry.way === 'W5')?.standing, 'nothing-for-this-file');

  // What the registry holds today decides what the real answer shows.
  const real = consider(await gate(input)).find((entry) => entry.way === 'W5');
  assert.equal(real?.standing !== 'not-in-this-build', registered.some((way) => way.id === 'W5'));
});

test('a way the catalogue does not know is still listed when it was asked, in way order', async () => {
  const w11: Way = { id: 'W11', probe: async () => [] };
  const w12: Way = { id: 'W12', probe: async () => [{ way: 'W12', operation: 'unfilter', state: 'NO_DETERMINISTIC_OUTCOME', condition: 'nothing', evidence: [] }] };
  const list = consider(await gate(fromBytes('plain.jpg', PLAIN_JPEG), [w12, w11]));
  assert.deepEqual(list.map((entry) => entry.way), [...PARTITION, 'W11', 'W12']);
  assert.deepEqual(list.slice(-2).map((entry) => [entry.name, entry.title, entry.standing]), [
    ['', 'way W11', 'nothing-for-this-file'],
    ['', 'way W12', 'answered'],
  ]);
});

test('the record is beside the verdicts: making it changes nothing in the answer, and the same answer gives the same record', async () => {
  const result = await gate(fromBytes('portrait.jpg', DEPTH_JPEG));
  const kept = structuredClone(result);
  const first = consider(result, { withExportSet: true });
  const second = consider(result, { withExportSet: true });
  assert.deepEqual(result, kept);
  assert.deepEqual(first, second);
});
