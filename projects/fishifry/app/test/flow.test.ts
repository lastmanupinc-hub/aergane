// The flows of the screen that need no screen: a set of files answered one after another, the words of an
// answer, the follow-up after a library pick, and the handles a device pick leaves behind.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gate } from '../src/core/gate.ts';
import { fromBytes } from '../src/core/input.ts';
import type { Finding, GateResult, MediaInput, Operation, PlatformBridge, State, Way } from '../src/core/types.ts';
import {
  STATES, STATE_WORDS, announcement, headline, itemsOfSet, libraryFollowUp, rememberingPicks, returnsFile, runSet,
  summarise, summaryWords, tally, tallyWords, throughBridge,
} from '../src/ui/flow.ts';
import type { Summary } from '../src/ui/flow.ts';
import { DEPTH_JPEG, EXPORT_FOLDER, NOT_MEDIA, PLAIN_JPEG } from './e2e/fixtures.ts';

function finding(way: string, operation: Operation, state: State, extra: Partial<Finding> = {}): Finding {
  return { way, operation, state, condition: `${way} says ${state}`, evidence: [`${way} evidence`], ...extra };
}

function way(id: string, findings: Finding[]): Way {
  return { id, probe: async () => findings };
}

function picked(name: string, bytes: Uint8Array, path?: string) {
  let slices = 0;
  return {
    name,
    size: bytes.length,
    ...(path === undefined ? {} : { webkitRelativePath: path }),
    slice(start?: number, end?: number) {
      slices += 1;
      return new Blob([bytes as BlobPart]).slice(start, end);
    },
    slices: () => slices,
  };
}

const OUTPUT = { bytes: Uint8Array.from([1, 2, 3]), mime: 'image/jpeg', note: 'the earlier file' };

test('the four states have four different plain headlines, and none of them is a score', () => {
  assert.equal(new Set(STATES.map((state) => STATE_WORDS[state])).size, 4);
  for (const state of STATES) assert.doesNotMatch(STATE_WORDS[state], /%|likely|probab|maybe/i);
});

test('DETERMINISTIC_COMPLIANCE that returns no file is worded "Nothing to undo", never "Returned"', async () => {
  const jpeg = fromBytes('a.jpg', PLAIN_JPEG);
  const unchanged = await gate(jpeg, [way('W5', [finding('W5', 'un-ai', 'DETERMINISTIC_COMPLIANCE')])]);
  assert.equal(unchanged.unAi.state, 'DETERMINISTIC_COMPLIANCE');
  assert.equal(headline(unchanged.unAi), 'Nothing to undo');
  assert.equal(headline(unchanged.unfilter), 'Cannot be determined');
  assert.equal(announcement(unchanged), 'Answer for a.jpg. Unfilter: cannot be determined. Un-AI: nothing to undo.');
  const row = summarise(0, 'a.jpg', unchanged);
  assert.deepEqual(row.returnedBy, { unfilter: [], unAi: [] });
  assert.equal(summaryWords(row, 'un-ai'), 'Nothing to undo');
  assert.equal(summaryWords(row, 'unfilter'), 'Cannot be determined');

  const returned = await gate(jpeg, [
    way('W2', [finding('W2', 'unfilter', 'DETERMINISTIC_COMPLIANCE', { output: OUTPUT })]),
    way('W5', [finding('W5', 'unfilter', 'DETERMINISTIC_COMPLIANCE'), finding('W5', 'un-ai', 'DETERMINISTIC_VIOLATION')]),
  ]);
  assert.equal(headline(returned.unfilter), 'Returned');
  assert.equal(headline(returned.unAi), 'Nothing earlier exists');
  assert.deepEqual(returned.unfilter.deciding.map(returnsFile), [true, false]);
  assert.deepEqual(summarise(3, 'x/a.jpg', returned).returnedBy, { unfilter: ['W2'], unAi: [] });

  const onDevice = finding('W1', 'unfilter', 'DETERMINISTIC_COMPLIANCE', {
    deviceOutput: { method: 'W1.share', args: { ref: 'r' }, mime: 'video/quicktime', note: 'held by the device' },
  });
  assert.equal(returnsFile(onDevice), true);
  assert.equal(headline((await gate(jpeg, [way('W1', [onDevice])])).unfilter), 'Returned');
});

test('the status line for the real answers: one sentence with both verdicts', async () => {
  assert.equal(
    announcement(await gate(fromBytes('portrait.jpg', DEPTH_JPEG))),
    'Answer for portrait.jpg. Unfilter: returned. Un-AI: cannot be determined.',
  );
  assert.equal(
    announcement(await gate(fromBytes('notes.txt', NOT_MEDIA))),
    'Answer for notes.txt. Unfilter: not a picture or video. Un-AI: not a picture or video.',
  );
});

test('a set is listed in path order, each file with the files of its own folder and no other; nothing is read', async () => {
  const files = Object.entries(EXPORT_FOLDER).reverse().map(([path, bytes]) => picked(path.slice(path.lastIndexOf('/') + 1), bytes, path));
  const items = itemsOfSet(files);
  assert.deepEqual(items.map((item) => item.path), Object.keys(EXPORT_FOLDER).sort());
  assert.equal(files.reduce((sum, file) => sum + file.slices(), 0), 0);
  for (const item of items) {
    const input = item.input() as MediaInput & { exportSet?: { self: string; entries: { path: string }[] } };
    assert.equal(input.name, item.path.slice(item.path.lastIndexOf('/') + 1));
    assert.equal(input.size, item.size);
    assert.equal(input.platform, undefined);
    const set = input.exportSet;
    assert.ok(set, 'the export set travels with the input');
    assert.equal(set.self, item.path);
    const folder = item.path.slice(0, item.path.lastIndexOf('/'));
    assert.deepEqual(
      set.entries.map((entry) => entry.path).sort(),
      Object.keys(EXPORT_FOLDER).filter((path) => path.slice(0, path.lastIndexOf('/')) === folder).sort(),
    );
  }
  // Files picked one by one have no path: the name stands for it, and they form one folder.
  const loose = itemsOfSet([picked('b.jpg', PLAIN_JPEG), picked('a.jpg', PLAIN_JPEG, '')]);
  assert.deepEqual(loose.map((item) => item.path), ['a.jpg', 'b.jpg']);
  assert.equal(itemsOfSet([]).length, 0);
  // The device, when there is one, is handed to every input.
  const bridge: PlatformBridge = { platform: 'android', call: async () => { throw new Error('unused'); } };
  assert.equal(itemsOfSet([picked('a.jpg', PLAIN_JPEG)], bridge)[0]?.input().platform, bridge);
});

function fakeResult(name: string, unfilter: State, unAi: State): GateResult {
  const verdict = (operation: Operation, state: State) => ({ operation, state, deciding: [finding('gate', operation, state)], findings: [] });
  return { name, size: 1, probed: [], unfilter: verdict('unfilter', unfilter), unAi: verdict('un-ai', unAi) };
}

test('a set is answered one file at a time, in order; a failure on one file is recorded and the rest go on', async () => {
  const items = itemsOfSet(['a.jpg', 'b.jpg', 'c.jpg'].map((name) => picked(name, PLAIN_JPEG)));
  const events: string[] = [];
  let inWork = 0;
  const { summaries, stopped } = await runSet(items, {
    async gate(input) {
      inWork += 1;
      assert.equal(inWork, 1, 'one file in work at a time');
      events.push(`gate ${input.name}`);
      await Promise.resolve();
      inWork -= 1;
      if (input.name === 'b.jpg') throw { message: 'the reader broke' };
      return fakeResult(input.name, 'DETERMINISTIC_VIOLATION', 'NO_DETERMINISTIC_OUTCOME');
    },
    each: (summary, done, total) => events.push(`each ${summary.path} ${done}/${total}`),
    pause: async () => void events.push('pause'),
    stopped: () => false,
  });
  assert.equal(stopped, false);
  assert.deepEqual(events, [
    'gate a.jpg', 'each a.jpg 1/3', 'pause', 'gate b.jpg', 'each b.jpg 2/3', 'pause', 'gate c.jpg', 'each c.jpg 3/3', 'pause',
  ]);
  assert.deepEqual(summaries.map((summary) => summary.index), [0, 1, 2]);
  // fishifry's own failure is NO_DETERMINISTIC_OUTCOME, and it says so; it is never an answer about the file.
  assert.deepEqual(summaries[1], {
    index: 1,
    path: 'b.jpg',
    size: PLAIN_JPEG.length,
    unfilter: 'NO_DETERMINISTIC_OUTCOME',
    unAi: 'NO_DETERMINISTIC_OUTCOME',
    returnedBy: { unfilter: [], unAi: [] },
    failure: 'the reader broke',
  });
  assert.equal(tally(summaries).failures, 1);
});

test('a stopped run keeps what was answered and asks for nothing more', async () => {
  const items = itemsOfSet(['a.jpg', 'b.jpg', 'c.jpg'].map((name) => picked(name, PLAIN_JPEG)));
  let asked = 0;
  let done = 0;
  const { summaries, stopped } = await runSet(items, {
    gate: async (input) => {
      asked += 1;
      return fakeResult(input.name, 'INVALID_INPUT', 'INVALID_INPUT');
    },
    each: () => void (done += 1),
    pause: async () => undefined,
    stopped: () => done >= 1,
  });
  assert.equal(stopped, true);
  assert.equal(asked, 1);
  assert.equal(summaries.length, 1);
  assert.equal(tallyWords(tally(summaries), true, 3), 'Stopped after 1 of 3 files. Unfilter: 1 not a picture or video. Un-AI: 1 not a picture or video.');
});

test('the tally counts each state per operation and says it in words', () => {
  const row = (index: number, unfilter: State, unAi: State, by: string[] = [], failure?: string): Summary => ({
    index, path: `f${index}`, size: 1, unfilter, unAi, returnedBy: { unfilter: by, unAi: [] }, ...(failure === undefined ? {} : { failure }),
  });
  const rows = [
    row(0, 'DETERMINISTIC_COMPLIANCE', 'NO_DETERMINISTIC_OUTCOME', ['W2']),
    row(1, 'DETERMINISTIC_COMPLIANCE', 'DETERMINISTIC_COMPLIANCE'),
    row(2, 'NO_DETERMINISTIC_OUTCOME', 'DETERMINISTIC_VIOLATION'),
    row(3, 'INVALID_INPUT', 'INVALID_INPUT'),
    row(4, 'NO_DETERMINISTIC_OUTCOME', 'NO_DETERMINISTIC_OUTCOME', [], 'broke'),
  ];
  const counted = tally(rows);
  assert.deepEqual(counted, {
    files: 5,
    unfilter: { DETERMINISTIC_COMPLIANCE: 2, DETERMINISTIC_VIOLATION: 0, NO_DETERMINISTIC_OUTCOME: 2, INVALID_INPUT: 1 },
    unAi: { DETERMINISTIC_COMPLIANCE: 1, DETERMINISTIC_VIOLATION: 1, NO_DETERMINISTIC_OUTCOME: 2, INVALID_INPUT: 1 },
    unchanged: { unfilter: 1, unAi: 1 },
    withReturn: 1,
    failures: 1,
  });
  assert.equal(
    tallyWords(counted, false, 5),
    '5 files answered. Unfilter: 1 returned, 1 nothing to undo, 2 cannot be determined, 1 not a picture or video. ' +
      'Un-AI: 1 nothing to undo, 1 nothing earlier exists, 2 cannot be determined, 1 not a picture or video. fishifry failed on 1.',
  );
  assert.equal(tallyWords(tally([rows[3] as Summary]), false, 1), '1 file answered. Unfilter: 1 not a picture or video. Un-AI: 1 not a picture or video.');
  assert.equal(tallyWords(tally([]), false, 0), '0 files answered.');
  assert.equal(tallyWords(tally([]), true, 4), 'Stopped after 0 of 4 files.');
});

test('after a library pick: permission is offered only when undetermined, the iCloud download only when access exists', () => {
  const withW1 = (state: State): GateResult => {
    const result = fakeResult('IMG.HEIC', 'NO_DETERMINISTIC_OUTCOME', 'NO_DETERMINISTIC_OUTCOME');
    result.unfilter.findings = [finding('W1', 'unfilter', state)];
    return result;
  };
  const refused = withW1('NO_DETERMINISTIC_OUTCOME');
  assert.equal(libraryFollowUp('notDetermined', refused, false), 'request-access');
  assert.equal(libraryFollowUp('authorized', refused, false), 'allow-network');
  assert.equal(libraryFollowUp('limited', refused, false), 'allow-network');
  assert.equal(libraryFollowUp('authorized', refused, true), undefined);
  assert.equal(libraryFollowUp('denied', refused, false), undefined);
  assert.equal(libraryFollowUp('restricted', refused, false), undefined);
  assert.equal(libraryFollowUp(undefined, refused, false), undefined);
  // W1 returned the original, or said nothing: there is nothing to follow up.
  assert.equal(libraryFollowUp('notDetermined', withW1('DETERMINISTIC_COMPLIANCE'), false), undefined);
  assert.equal(libraryFollowUp('notDetermined', fakeResult('a', 'INVALID_INPUT', 'INVALID_INPUT'), false), undefined);
});

test('the handles of library picks are remembered and released once, whatever the device answers', async () => {
  const calls: { method: string; args?: Record<string, unknown> }[] = [];
  const answers: unknown[] = [{ token: 't1', ref: 'r1' }, { cancelled: true }, { token: '' }, { token: 't2' }];
  const device: PlatformBridge = {
    platform: 'ios',
    async call<T>(method: string, args?: Record<string, unknown>): Promise<T> {
      calls.push(args === undefined ? { method } : { method, args });
      if (method === 'W1.release' && args?.['token'] === 't1') throw new Error('already gone');
      return (method === 'W1.pick' ? answers.shift() : { ok: true }) as T;
    },
  };
  const remembering = rememberingPicks(device);
  assert.equal(remembering.bridge.platform, 'ios');
  for (let pick = 0; pick < 4; pick += 1) await remembering.bridge.call('W1.pick');
  assert.deepEqual(await remembering.bridge.call('W1.describe', { ref: 'r1' }), { ok: true });
  calls.length = 0;
  await remembering.release();
  assert.deepEqual(calls, [{ method: 'W1.release', args: { token: 't1' } }, { method: 'W1.release', args: { token: 't2' } }]);
  calls.length = 0;
  await remembering.release();
  assert.deepEqual(calls, []);
});

test('the same input can be asked again through another bridge, and reads the same bytes', async () => {
  const first: PlatformBridge = { platform: 'ios', call: async () => { throw new Error('first'); } };
  const second: PlatformBridge = { platform: 'ios', call: async () => { throw new Error('second'); } };
  const input: MediaInput = { ...fromBytes('a.jpg', PLAIN_JPEG), platform: first };
  const again = throughBridge(input, second);
  assert.equal(again.platform, second);
  assert.equal(input.platform, first);
  assert.equal(again.name, 'a.jpg');
  assert.deepEqual(await again.read(0, 4), PLAIN_JPEG.subarray(0, 4));
});
