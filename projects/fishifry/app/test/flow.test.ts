// The flows of the screen that need no screen: a set of files answered one after another, the words of an
// answer, the follow-up after a library pick, and the handles a device pick leaves behind.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gate } from '../src/core/gate.ts';
import { fromBytes } from '../src/core/input.ts';
import { outputName } from '../src/core/name.ts';
import { pngText } from '../src/core/png.ts';
import { editLine, methodLine, reversalOutput } from '../src/core/reversal.ts';
import type { Basis, EditFound, Finding, GateResult, MediaInput, Method, Operation, PlatformBridge, Raster, State, Way } from '../src/core/types.ts';
import {
  BASIS_WORDS, FOUND_AND_REVERSED, FOUND_NOT_REVERSED, STATES, STATE_WORDS, announcement, basesOf, basisNote, findingWords,
  foundShown, headline, itemsOfSet, leadingBasis, libraryFollowUp, rememberingPicks, returnsFile, runSet, summarise,
  summaryWords, tally, tallyWords, throughBridge,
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

// ---------- a reversal (F-0010): an estimate, worded apart from a returned original and from "Nothing to undo" ----------

const METHOD: Method = { name: 'fixed-test-method', version: '1.0', weights: 'ab'.repeat(32) };
const EDITS: EditFound[] = [
  { kind: 'skin smoothing', where: 'the face, rows 10 to 40', measure: 'high-frequency energy 0.12 of the surrounding skin' },
  { kind: 'warm colour cast', where: 'the whole picture', measure: 'grey-world gains R 1.18, G 1.00, B 0.84' },
];
const RASTER: Raster = { width: 2, height: 2, data: Uint8ClampedArray.from([9, 8, 7, 255, 6, 5, 4, 255, 3, 2, 1, 255, 0, 1, 2, 255]) };

function reversal(wayId: string, operation: Operation): Finding {
  return finding(wayId, operation, 'DETERMINISTIC_COMPLIANCE', {
    basis: 'reversal', edits: EDITS, method: METHOD, output: reversalOutput(RASTER, METHOD, EDITS),
  });
}

test('the three ways DETERMINISTIC_COMPLIANCE is reached have three different words, and a reversal is called an estimate', () => {
  assert.deepEqual(BASIS_WORDS, { original: 'Returned', record: 'Nothing to undo', reversal: 'Reversed (estimate)' });
  assert.equal(new Set(Object.values(BASIS_WORDS)).size, 3);
  assert.doesNotMatch(BASIS_WORDS.reversal, /original|returned|%|likely|probab|maybe/i);
});

test('a reversal alone is headlined "Reversed (estimate)", never "Returned", in the answer, the status line and the row of a set', async () => {
  const jpeg = fromBytes('sent.jpg', PLAIN_JPEG);
  const result = await gate(jpeg, [way('W8', [reversal('W8', 'unfilter')])]);
  assert.equal(result.unfilter.state, 'DETERMINISTIC_COMPLIANCE');
  assert.equal(leadingBasis(result.unfilter), 'reversal');
  assert.equal(headline(result.unfilter), 'Reversed (estimate)');
  assert.equal(leadingBasis(result.unAi), undefined);
  assert.equal(announcement(result), 'Answer for sent.jpg. Unfilter: reversed (estimate). Un-AI: cannot be determined.');
  const summary = summarise(0, 'sent.jpg', result);
  assert.deepEqual(summary.basis, { unfilter: 'reversal' });
  assert.deepEqual(summary.returnedBy, { unfilter: ['W8'], unAi: [] });
  assert.equal(summaryWords(summary, 'unfilter'), 'Reversed (estimate)');
  assert.equal(summaryWords(summary, 'un-ai'), 'Cannot be determined');
  assert.equal(tallyWords(tally([summary]), false, 1), '1 file answered. Unfilter: 1 reversed (estimate). Un-AI: 1 cannot be determined.');
});

test('a verdict is worded by the strongest thing found, and each finding keeps its own words', async () => {
  const jpeg = fromBytes('sent.jpg', PLAIN_JPEG);
  const original = finding('W2', 'unfilter', 'DETERMINISTIC_COMPLIANCE', { output: OUTPUT });
  const record = finding('W5', 'unfilter', 'DETERMINISTIC_COMPLIANCE');
  const estimate = reversal('W7', 'unfilter');

  // An original beside an estimate: the headline is the original's; the estimate still says what it is.
  const both = (await gate(jpeg, [way('W7', [estimate]), way('W2', [original])])).unfilter;
  assert.deepEqual(basesOf(both), ['original', 'reversal']);
  assert.equal(headline(both), 'Returned');
  assert.deepEqual(both.deciding.map(findingWords), ['Returned', 'Reversed (estimate)']);

  // A record beside an estimate: the signed record leads.
  const recorded = (await gate(jpeg, [way('W5', [record]), way('W7', [estimate])])).unfilter;
  assert.deepEqual(basesOf(recorded), ['record', 'reversal']);
  assert.equal(headline(recorded), 'Nothing to undo');
  assert.deepEqual(recorded.deciding.map(findingWords), ['Nothing to undo', 'Reversed (estimate)']);

  // Two estimates: one basis, so the headline alone says it.
  const two = (await gate(jpeg, [way('W7', [estimate]), way('W8', [reversal('W8', 'unfilter')])])).unfilter;
  assert.deepEqual(basesOf(two), ['reversal']);
  assert.equal(headline(two), 'Reversed (estimate)');

  // Any other state is worded by its state.
  assert.equal(findingWords(finding('W10', 'un-ai', 'DETERMINISTIC_VIOLATION')), 'Nothing earlier exists');
  assert.equal(findingWords(finding('W8', 'un-ai', 'NO_DETERMINISTIC_OUTCOME')), 'Cannot be determined');
  assert.deepEqual(basesOf((await gate(jpeg, [])).unfilter), []);
});

test('the edits and the method of a finding are shown: as reversed for a reversal, as found and not reversed otherwise', () => {
  const estimate = reversal('W8', 'unfilter');
  assert.deepEqual(foundShown(estimate), {
    label: FOUND_AND_REVERSED,
    edits: EDITS.map(editLine),
    method: methodLine(METHOD),
  });
  assert.match(foundShown(estimate)?.method ?? '', new RegExp(`^fixed-test-method 1\\.0, weights SHA-256 ${'ab'.repeat(32)}$`));
  for (const edit of EDITS) {
    const line = editLine(edit);
    assert.ok(line.includes(edit.kind) && line.includes(edit.where) && line.includes(edit.measure));
  }

  // Signs of an edit that could not be reversed: named, and never worded as reversed.
  const unsettled = finding('W8', 'un-ai', 'NO_DETERMINISTIC_OUTCOME', { edits: [EDITS[0] as EditFound], method: { name: 'm', version: '2' } });
  assert.deepEqual(foundShown(unsettled), { label: FOUND_NOT_REVERSED, edits: [editLine(EDITS[0] as EditFound)], method: 'm 2' });
  assert.notEqual(FOUND_NOT_REVERSED, FOUND_AND_REVERSED);
  assert.doesNotMatch(FOUND_NOT_REVERSED, /and reversed/);

  // A method that looked and names no edit; a finding that names neither.
  assert.deepEqual(foundShown(finding('W7', 'unfilter', 'NO_DETERMINISTIC_OUTCOME', { method: { name: 'm', version: '2' } })), {
    label: FOUND_NOT_REVERSED, edits: [], method: 'm 2',
  });
  assert.equal(foundShown(finding('W2', 'unfilter', 'DETERMINISTIC_COMPLIANCE', { output: OUTPUT })), undefined);
  assert.equal(foundShown(finding('W2', 'unfilter', 'NO_DETERMINISTIC_OUTCOME', { edits: [] })), undefined);
});

test('what the screen says under a successful finding: an estimate is not the original and not proof of who is pictured', () => {
  const estimate = basisNote(reversal('W8', 'unfilter')) ?? '';
  assert.match(estimate, /not the original/);
  assert.match(estimate, /not proof of who is in the picture/);
  assert.match(estimate, /edited/);
  const unchanged = basisNote(finding('W5', 'un-ai', 'DETERMINISTIC_COMPLIANCE')) ?? '';
  assert.match(unchanged, /its own original/);
  assert.match(unchanged, /No other file is returned/);
  // A returned original speaks through its own note; any other state has no such line.
  assert.equal(basisNote(finding('W2', 'unfilter', 'DETERMINISTIC_COMPLIANCE', { output: OUTPUT })), undefined);
  assert.equal(basisNote(finding('W5', 'un-ai', 'DETERMINISTIC_VIOLATION')), undefined);
  assert.equal(basisNote(finding('W8', 'un-ai', 'NO_DETERMINISTIC_OUTCOME', { edits: EDITS })), undefined);
});

test('the file of a reversal says what it is in its name, in its note and inside', () => {
  const estimate = reversal('W8', 'unfilter');
  const output = estimate.output as NonNullable<Finding['output']>;
  assert.equal(outputName('sent photo.jpg', 'W8', output.mime, true), 'sent_photo.fishifry-W8-reversed-estimate.png');
  assert.equal(outputName('sent photo.jpg', 'W2', 'image/jpeg'), 'sent_photo.fishifry-W2.jpg');
  assert.match(output.note, /estimate/);
  assert.match(output.note, /not the original/);
  const fields = pngText(output.bytes);
  assert.equal(fields.find((field) => field.keyword === 'Software')?.text, 'fishifry');
  assert.match(fields.find((field) => field.keyword === 'Description')?.text ?? '', /^Reversed \(estimate\) by fishifry\. This is not the original\./);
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
    basis: {},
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
  const row = (
    index: number, unfilter: State, unAi: State, by: string[] = [], failure?: string, basis: { unfilter?: Basis; unAi?: Basis } = {},
  ): Summary => ({
    index, path: `f${index}`, size: 1, unfilter, unAi, returnedBy: { unfilter: by, unAi: [] }, basis, ...(failure === undefined ? {} : { failure }),
  });
  const rows = [
    row(0, 'DETERMINISTIC_COMPLIANCE', 'NO_DETERMINISTIC_OUTCOME', ['W2'], undefined, { unfilter: 'original' }),
    row(1, 'DETERMINISTIC_COMPLIANCE', 'DETERMINISTIC_COMPLIANCE', [], undefined, { unfilter: 'record', unAi: 'record' }),
    row(2, 'NO_DETERMINISTIC_OUTCOME', 'DETERMINISTIC_VIOLATION'),
    row(3, 'INVALID_INPUT', 'INVALID_INPUT'),
    row(4, 'NO_DETERMINISTIC_OUTCOME', 'NO_DETERMINISTIC_OUTCOME', [], 'broke'),
    row(5, 'DETERMINISTIC_COMPLIANCE', 'NO_DETERMINISTIC_OUTCOME', ['W8'], undefined, { unfilter: 'reversal' }),
  ];
  const counted = tally(rows);
  assert.deepEqual(counted, {
    files: 6,
    unfilter: { DETERMINISTIC_COMPLIANCE: 3, DETERMINISTIC_VIOLATION: 0, NO_DETERMINISTIC_OUTCOME: 2, INVALID_INPUT: 1 },
    unAi: { DETERMINISTIC_COMPLIANCE: 1, DETERMINISTIC_VIOLATION: 1, NO_DETERMINISTIC_OUTCOME: 3, INVALID_INPUT: 1 },
    unchanged: { unfilter: 1, unAi: 1 },
    reversed: { unfilter: 1, unAi: 0 },
    withReturn: 2,
    failures: 1,
  });
  // An estimate is counted apart: never among the returned, never among the nothing-to-undo.
  assert.equal(
    tallyWords(counted, false, 6),
    '6 files answered. Unfilter: 1 returned, 1 nothing to undo, 1 reversed (estimate), 2 cannot be determined, 1 not a picture or video. ' +
      'Un-AI: 1 nothing to undo, 1 nothing earlier exists, 3 cannot be determined, 1 not a picture or video. fishifry failed on 1.',
  );
  assert.equal(summaryWords(rows[5] as Summary, 'unfilter'), 'Reversed (estimate)');
  assert.equal(summaryWords(rows[0] as Summary, 'unfilter'), 'Returned');
  assert.equal(summaryWords(rows[1] as Summary, 'un-ai'), 'Nothing to undo');
  assert.equal(summaryWords(rows[5] as Summary, 'un-ai'), 'Cannot be determined');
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
