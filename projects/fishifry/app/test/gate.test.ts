// The verdict rule of F-0010, exercised with ways made in the test. Nothing is random.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gate, orderWays, registeredWays } from '../src/core/gate.ts';
import { fromBytes } from '../src/core/input.ts';
import type { Finding, MediaInput, Operation, State, Way } from '../src/core/types.ts';

const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0xff, 0xd9]);
const TEXT = Uint8Array.from([0x68, 0x65, 0x6c, 0x6c, 0x6f]);

function finding(way: string, operation: Operation, state: State, extra: Partial<Finding> = {}): Finding {
  return { way, operation, state, condition: `${way} says ${state}`, evidence: [`${way} evidence`], ...extra };
}

function way(id: string, findings: Finding[] | ((input: MediaInput) => Promise<Finding[]>)): Way {
  return {
    id,
    probe: typeof findings === 'function' ? findings : async () => findings,
  };
}

test('the registry holds ways with distinct ids, in way order', () => {
  const ids = registeredWays().map((w) => w.id);
  assert.deepEqual(ids, orderWays(registeredWays()).map((w) => w.id));
  assert.equal(new Set(ids).size, ids.length);
});

test('way order is numeric, and one id cannot be registered twice', () => {
  const ordered = orderWays([way('W10', []), way('W2', []), way('W1', []), { not: 'a way' }]);
  assert.deepEqual(ordered.map((w) => w.id), ['W1', 'W2', 'W10']);
  assert.throws(() => orderWays([way('W1', []), way('W1', [])]), /registered twice/);
});

test('with no way registered a readable file is NO_DETERMINISTIC_OUTCOME for both operations and names what would settle it', async () => {
  const result = await gate(fromBytes('picture.jpg', JPEG), []);
  assert.equal(result.container?.format, 'jpeg');
  assert.deepEqual(result.probed, []);
  for (const verdict of [result.unfilter, result.unAi]) {
    assert.equal(verdict.state, 'NO_DETERMINISTIC_OUTCOME');
    assert.equal(verdict.deciding.length, 1);
    const own = verdict.deciding[0] as Finding;
    assert.equal(own.way, 'gate');
    assert.equal(own.operation, verdict.operation);
    assert.ok(own.condition.length > 0);
    // F-0010: an original settles it, and so does a method that reverses the edit as an estimate. Neither limit of
    // the superseded meaning is stated: the original is not required, and finding nothing is not proof of no edit.
    assert.ok(own.requirement && own.requirement.includes('original'));
    assert.match(own.requirement, /^Either one\./);
    assert.match(own.requirement, /reverses it, as an estimate/);
    assert.match(own.condition, /That is not proof that no (filter was applied|AI was used)\.$/);
    assert.doesNotMatch(`${own.condition} ${own.requirement}`, /only when|must exist|never uses/i);
    assert.ok(own.evidence.includes('ways registered: none'));
    assert.equal(own.output, undefined);
  }
  assert.equal(result.unfilter.operation, 'unfilter');
  assert.equal(result.unAi.operation, 'un-ai');
});

test('bytes that are not a picture or video are INVALID_INPUT and no way is probed', async () => {
  let probes = 0;
  const counting = way('W1', async () => {
    probes++;
    return [];
  });
  const result = await gate(fromBytes('notes.txt', TEXT), [counting]);
  assert.equal(probes, 0);
  assert.equal(result.container, undefined);
  for (const verdict of [result.unfilter, result.unAi]) {
    assert.equal(verdict.state, 'INVALID_INPUT');
    const own = verdict.deciding[0] as Finding;
    assert.equal(own.way, 'gate');
    assert.match(own.condition, /Not a readable picture or video/);
    assert.deepEqual(own.evidence, ['first bytes: 68 65 6c 6c 6f']);
    assert.ok(own.requirement && own.requirement.includes('JPEG'));
  }
  const empty = await gate(fromBytes('empty', new Uint8Array(0)), []);
  assert.equal(empty.unfilter.state, 'INVALID_INPUT');
  assert.deepEqual((empty.unAi.deciding[0] as Finding).evidence, ['length: 0 bytes']);
});

test('COMPLIANCE if any way returns it; every successful way is kept, in way order', async () => {
  const original = Uint8Array.from([1, 2, 3]);
  const output = { bytes: original, mime: 'image/jpeg', note: 'the earlier file' };
  const ways = [
    way('W5', [finding('W5', 'unfilter', 'DETERMINISTIC_VIOLATION')]),
    way('W2', [finding('W2', 'unfilter', 'DETERMINISTIC_COMPLIANCE', { output })]),
    way('W1', [finding('W1', 'unfilter', 'DETERMINISTIC_COMPLIANCE', { output })]),
    way('W7', [finding('W7', 'unfilter', 'NO_DETERMINISTIC_OUTCOME')]),
  ];
  const result = await gate(fromBytes('picture.jpg', JPEG), ways);
  assert.deepEqual(result.probed, ['W1', 'W2', 'W5', 'W7']);
  assert.equal(result.unfilter.state, 'DETERMINISTIC_COMPLIANCE');
  assert.deepEqual(result.unfilter.deciding.map((f) => f.way), ['W1', 'W2']);
  assert.deepEqual(result.unfilter.findings.map((f) => f.way), ['W1', 'W2', 'W5', 'W7']);
  assert.equal(result.unfilter.deciding[0]?.output?.bytes, original);
  // The other operation is settled on its own findings: here there are none.
  assert.equal(result.unAi.state, 'NO_DETERMINISTIC_OUTCOME');
  assert.equal(result.unAi.deciding[0]?.way, 'gate');
  assert.ok(result.unAi.deciding[0]?.evidence.includes('ways probed, none with a finding: W1, W2, W5, W7'));
});

test('else VIOLATION if any way proves it', async () => {
  const ways = [
    way('W1', [finding('W1', 'un-ai', 'NO_DETERMINISTIC_OUTCOME')]),
    way('W5', [finding('W5', 'un-ai', 'DETERMINISTIC_VIOLATION')]),
    way('W2', [finding('W2', 'un-ai', 'INVALID_INPUT')]),
  ];
  const result = await gate(fromBytes('picture.jpg', JPEG), ways);
  assert.equal(result.unAi.state, 'DETERMINISTIC_VIOLATION');
  assert.deepEqual(result.unAi.deciding.map((f) => f.way), ['W5']);
});

test('else INVALID_INPUT if no way could read the file', async () => {
  const ways = [
    way('W1', [finding('W1', 'unfilter', 'INVALID_INPUT')]),
    way('W2', [finding('W2', 'unfilter', 'INVALID_INPUT')]),
  ];
  const result = await gate(fromBytes('picture.jpg', JPEG), ways);
  assert.equal(result.unfilter.state, 'INVALID_INPUT');
  assert.deepEqual(result.unfilter.deciding.map((f) => f.way), ['W1', 'W2']);
});

test('else NO_DETERMINISTIC_OUTCOME, decided by the ways that say so', async () => {
  const ways = [
    way('W1', [finding('W1', 'unfilter', 'INVALID_INPUT')]),
    way('W2', [finding('W2', 'unfilter', 'NO_DETERMINISTIC_OUTCOME', { requirement: 'the original' })]),
  ];
  const result = await gate(fromBytes('picture.jpg', JPEG), ways);
  assert.equal(result.unfilter.state, 'NO_DETERMINISTIC_OUTCOME');
  assert.deepEqual(result.unfilter.deciding.map((f) => f.way), ['W2']);
  assert.equal(result.unfilter.deciding[0]?.requirement, 'the original');
});

test('a way that fails does not decide the file; the others still do', async () => {
  const ways = [
    way('W1', async () => {
      throw new Error('truncated box');
    }),
    way('W2', [finding('W2', 'unfilter', 'DETERMINISTIC_VIOLATION')]),
  ];
  const result = await gate(fromBytes('picture.jpg', JPEG), ways);
  assert.equal(result.unfilter.state, 'DETERMINISTIC_VIOLATION');
  assert.equal(result.unAi.state, 'NO_DETERMINISTIC_OUTCOME');
  const failure = result.unAi.deciding[0] as Finding;
  assert.equal(failure.way, 'W1');
  assert.match(failure.condition, /Way W1 failed while reading the file: truncated box/);
  assert.match(failure.requirement ?? '', /defect in fishifry/);
});

test('a finding that breaks the contract counts as a failed way', async () => {
  const output = { bytes: Uint8Array.from([1]), mime: 'image/jpeg', note: 'n' };
  const cases: Finding[] = [
    finding('W1', 'unfilter', 'NO_DETERMINISTIC_OUTCOME', { output }),
    finding('W9', 'unfilter', 'DETERMINISTIC_COMPLIANCE'),
    finding('W1', 'unfilter', 'DETERMINISTIC_COMPLIANCE', { condition: '' }),
    { ...finding('W1', 'unfilter', 'DETERMINISTIC_COMPLIANCE'), state: 'PROBABLY' as State },
    { ...finding('W1', 'unfilter', 'DETERMINISTIC_COMPLIANCE'), operation: 'enhance' as Operation },
  ];
  for (const broken of cases) {
    const result = await gate(fromBytes('picture.jpg', JPEG), [way('W1', [broken])]);
    assert.equal(result.unfilter.state, 'NO_DETERMINISTIC_OUTCOME');
    assert.match((result.unfilter.deciding[0] as Finding).condition, /Way W1 failed/);
  }
});

test('a way is handed the container and can read the bytes', async () => {
  let seen: { format?: string; first?: number; tail?: number; past?: number } = {};
  const reading = way('W2', async (input) => {
    const first = await input.read(0, 2);
    const tail = await input.read(input.size - 2, 10);
    const past = await input.read(input.size + 5, 4);
    seen = { format: input.container?.format, first: first[1], tail: tail.length, past: past.length };
    return [];
  });
  await gate(fromBytes('picture.jpg', JPEG), [reading]);
  assert.deepEqual(seen, { format: 'jpeg', first: 0xd8, tail: 2, past: 0 });
});

test('pixels the platform set reach the ways for a picture; a video reaches them without', async () => {
  const MP4 = Uint8Array.from([0, 0, 0, 0x10, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0]);
  const raster = { width: 1, height: 1, data: new Uint8ClampedArray(4) };
  const pixels = async () => raster;
  const seen: Record<string, unknown> = {};
  const looking = way('W7', async (input) => {
    seen[input.name] = input.pixels;
    return [];
  });
  const picture = { ...fromBytes('picture.jpg', JPEG), pixels };
  const video = { ...fromBytes('clip.mp4', MP4), pixels };
  assert.equal((await gate(picture, [looking])).container?.kind, 'picture');
  assert.equal((await gate(video, [looking])).container?.kind, 'video');
  assert.equal(seen['picture.jpg'], pixels);
  assert.equal(Object.hasOwn(seen, 'clip.mp4'), true);
  assert.equal(seen['clip.mp4'], undefined);
  assert.equal(video.pixels, pixels, 'the input itself is left as it was given');
});

test('the same file gives the same result twice', async () => {
  const ways = [way('W2', [finding('W2', 'unfilter', 'NO_DETERMINISTIC_OUTCOME')])];
  const first = await gate(fromBytes('picture.jpg', JPEG), ways);
  const second = await gate(fromBytes('picture.jpg', JPEG), ways);
  assert.deepEqual(first, second);
});

test('a file whose first bytes cannot be read is INVALID_INPUT for both operations; the gate does not throw and asks no way', async () => {
  let probes = 0;
  const counting = way('W1', async () => {
    probes++;
    return [];
  });
  const unreadable: MediaInput = {
    name: 'gone.jpg',
    size: 4096,
    read: async () => {
      throw new Error('the file is no longer there');
    },
  };
  const result = await gate(unreadable, [counting]);
  assert.equal(probes, 0);
  assert.deepEqual(result.probed, []);
  assert.equal(result.container, undefined);
  for (const verdict of [result.unfilter, result.unAi]) {
    assert.equal(verdict.state, 'INVALID_INPUT');
    const own = verdict.deciding[0] as Finding;
    assert.equal(own.way, 'gate');
    assert.match(own.condition, /could not be read \(the file is no longer there\)/);
    assert.deepEqual(own.evidence, ['first bytes: not read']);
    assert.match(own.requirement ?? '', /Whoever holds the file/);
    assert.equal(own.output, undefined);
  }
  // A read that gives something other than bytes is the same case.
  const wrong = await gate({ name: 'odd.jpg', size: 10, read: async () => 'text' as unknown as Uint8Array }, [counting]);
  assert.equal(wrong.unfilter.state, 'INVALID_INPUT');
  assert.equal(wrong.unAi.state, 'INVALID_INPUT');
  assert.equal(probes, 0);
});

test('a requirement that is not text breaks the contract and counts as a failed way', async () => {
  const broken = { ...finding('W1', 'unfilter', 'NO_DETERMINISTIC_OUTCOME'), requirement: { who: 'someone' } as unknown as string };
  const result = await gate(fromBytes('picture.jpg', JPEG), [way('W1', [broken])]);
  assert.equal(result.unfilter.state, 'NO_DETERMINISTIC_OUTCOME');
  const failure = result.unfilter.deciding[0] as Finding;
  assert.match(failure.condition, /Way W1 failed/);
  assert.equal(typeof failure.requirement, 'string');
});

test('a way that throws something that is not an Error, or never returns a list, is a failed way and nothing more', async () => {
  const ways = [
    way('W1', async () => {
      throw 'a bare string';
    }),
    way('W2', (async () => undefined) as unknown as (input: MediaInput) => Promise<Finding[]>),
    way('W4', (() => {
      throw new RangeError('thrown before any promise');
    }) as unknown as (input: MediaInput) => Promise<Finding[]>),
  ];
  const result = await gate(fromBytes('picture.jpg', JPEG), ways);
  for (const verdict of [result.unfilter, result.unAi]) {
    assert.equal(verdict.state, 'NO_DETERMINISTIC_OUTCOME');
    assert.deepEqual(verdict.deciding.map((f) => f.way), ['W1', 'W2', 'W4']);
    for (const failure of verdict.deciding) {
      assert.match(failure.condition, /failed while reading the file/);
      assert.equal(failure.output, undefined);
    }
  }
});

test('a deterministic state with no evidence is not a proof: it counts as a failed way and returns nothing', async () => {
  const output = { bytes: Uint8Array.from([1]), mime: 'image/jpeg', note: 'n' };
  for (const state of ['DETERMINISTIC_COMPLIANCE', 'DETERMINISTIC_VIOLATION'] as const) {
    const bare = finding('W1', 'unfilter', state, { evidence: [], ...(state === 'DETERMINISTIC_COMPLIANCE' ? { output } : {}) });
    const result = await gate(fromBytes('picture.jpg', JPEG), [way('W1', [bare])]);
    assert.equal(result.unfilter.state, 'NO_DETERMINISTIC_OUTCOME', state);
    assert.match((result.unfilter.deciding[0] as Finding).condition, /Way W1 failed while reading the file: a finding states DETERMINISTIC_\w+ with no evidence/);
    assert.equal(result.unfilter.findings.some((f) => f.output !== undefined), false);
  }
  // A refusal may come without evidence; it claims no proof.
  const refusal = await gate(fromBytes('picture.jpg', JPEG), [way('W1', [finding('W1', 'unfilter', 'NO_DETERMINISTIC_OUTCOME', { evidence: [] })])]);
  assert.equal(refusal.unfilter.deciding[0]?.way, 'W1');
  assert.equal(refusal.unfilter.deciding[0]?.condition, 'W1 says NO_DETERMINISTIC_OUTCOME');
});
