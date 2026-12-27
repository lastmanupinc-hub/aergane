// The "considered" record (F-0009): every way of the partition, and where it stands for one answered file.
// A record beside the verdicts: these tests also hold it to never changing or deciding one.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { catalogue, consider, wayLabel } from '../src/core/considered.ts';
import { gate, registeredWays } from '../src/core/gate.ts';
import { fromBytes } from '../src/core/input.ts';
import type { Finding, Way } from '../src/core/types.ts';
import { DEPTH_JPEG, MOSAIC_DNG, NOT_MEDIA, PLAIN_JPEG, PLAIN_MP4 } from './e2e/fixtures.ts';

const PARTITION = ['W1', 'W2', 'W3', 'W4', 'W5', 'W6', 'W7'];

function standings(list: ReturnType<typeof consider>): Record<string, string> {
  return Object.fromEntries(list.map((entry) => [entry.way, entry.standing]));
}

test('the catalogue is the seven ways of the partition, in order, each with a short name and a title', () => {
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
  assert.equal(wayLabel('W9'), 'Way W9');
  assert.equal(wayLabel('gate'), 'fishifry');
});

test('all seven ways are shown for every kind of answer, in way order, each with its reason', async () => {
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
    // W3 and W7 have no module: closed for every file, with the proof named.
    const by = standings(list);
    assert.equal(by['W3'], 'closed');
    assert.equal(by['W7'], 'closed');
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
  for (const id of ['W1', 'W2', 'W4', 'W5', 'W6']) assert.equal(text[id], 'not-asked', id);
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
  const w9: Way = { id: 'W9', probe: async () => [] };
  const w10: Way = { id: 'W10', probe: async () => [{ way: 'W10', operation: 'unfilter', state: 'NO_DETERMINISTIC_OUTCOME', condition: 'nothing', evidence: [] }] };
  const list = consider(await gate(fromBytes('plain.jpg', PLAIN_JPEG), [w10, w9]));
  assert.deepEqual(list.map((entry) => entry.way), [...PARTITION, 'W9', 'W10']);
  assert.deepEqual(list.slice(-2).map((entry) => [entry.name, entry.title, entry.standing]), [
    ['', 'way W9', 'nothing-for-this-file'],
    ['', 'way W10', 'answered'],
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
