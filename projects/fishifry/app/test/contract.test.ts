// The contract addendum F-0009: a returned original may stay on the device side (Finding.deviceOutput).
// The gate's rule for it, and W1's oversize answer, on fixed vectors.
// The contract of F-0010: a basis for every DETERMINISTIC_COMPLIANCE, what a reversal must carry, and the order in
// which successful findings are kept. Nothing is random.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BASES, basisOf, gate } from '../src/core/gate.ts';
import { fromBytes } from '../src/core/input.ts';
import { encodeRaster, pngText } from '../src/core/png.ts';
import { MADE_BY, REVERSAL_MIME, reversalNote, reversalOutput, reversalStatement, reversalText } from '../src/core/reversal.ts';
import type { DeviceOutput, EditFound, Finding, Method, Output, PlatformBridge, Raster, State, Way } from '../src/core/types.ts';
import { METHOD, way as W1, withNetwork } from '../src/ways/W1/index.ts';

const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0xff, 0xd9]);
const ascii = (s: string): number[] => Array.from(s, (c) => c.charCodeAt(0));
const MOV = Uint8Array.from([0, 0, 0, 20, ...ascii('ftypqt  '), 0, 0, 0, 0, ...ascii('qt  '), 1, 2, 3, 4]);

const HELD: DeviceOutput = { method: 'W9.save', args: { ref: 'r1' }, mime: 'video/quicktime', note: 'the original, held by the device' };

function wayReturning(state: State, extra: Partial<Finding>): Way {
  return {
    id: 'W9',
    async probe() {
      return [{ way: 'W9', operation: 'unfilter', state, condition: 'a condition', evidence: ['a line'], ...extra }];
    },
  };
}

test('a compliance finding may carry a device output instead of bytes, and it decides the verdict like any other', async () => {
  const result = await gate(fromBytes('a.jpg', JPEG), [wayReturning('DETERMINISTIC_COMPLIANCE', { deviceOutput: HELD })]);
  assert.equal(result.unfilter.state, 'DETERMINISTIC_COMPLIANCE');
  assert.equal(result.unfilter.deciding.length, 1);
  assert.deepEqual(result.unfilter.deciding[0]?.deviceOutput, HELD);
  assert.equal(result.unfilter.deciding[0]?.output, undefined);
  // The other operation got no finding: the gate answers it itself, as before.
  assert.equal(result.unAi.state, 'NO_DETERMINISTIC_OUTCOME');
  assert.equal(result.unAi.deciding[0]?.way, 'gate');
});

test('a device output with any other state, beside bytes, or malformed, is a failure of the way and never a return', async () => {
  const cases: [State, Partial<Finding>, RegExp][] = [
    ['NO_DETERMINISTIC_OUTCOME', { deviceOutput: HELD }, /returns a device output with state NO_DETERMINISTIC_OUTCOME/],
    ['DETERMINISTIC_VIOLATION', { deviceOutput: HELD }, /returns a device output with state DETERMINISTIC_VIOLATION/],
    ['INVALID_INPUT', { deviceOutput: HELD }, /returns a device output with state INVALID_INPUT/],
    [
      'DETERMINISTIC_COMPLIANCE',
      { deviceOutput: HELD, output: { bytes: JPEG, mime: 'image/jpeg', note: 'n' } },
      /returns an output both in memory and on the device/,
    ],
    ['DETERMINISTIC_COMPLIANCE', { deviceOutput: { ...HELD, method: '' } }, /malformed device output/],
    ['DETERMINISTIC_COMPLIANCE', { deviceOutput: { ...HELD, args: [] as unknown as Record<string, unknown> } }, /malformed device output/],
    ['DETERMINISTIC_COMPLIANCE', { deviceOutput: { method: 'W9.save', args: {}, mime: 'x' } as unknown as DeviceOutput }, /malformed device output/],
    ['DETERMINISTIC_COMPLIANCE', { deviceOutput: null as unknown as DeviceOutput }, /malformed device output/],
  ];
  for (const [state, extra, message] of cases) {
    const result = await gate(fromBytes('a.jpg', JPEG), [wayReturning(state, extra)]);
    for (const verdict of [result.unfilter, result.unAi]) {
      assert.equal(verdict.state, 'NO_DETERMINISTIC_OUTCOME');
      for (const finding of verdict.findings) {
        assert.equal(finding.output, undefined);
        assert.equal(finding.deviceOutput, undefined);
      }
    }
    assert.match(result.unfilter.deciding[0]?.condition ?? '', message);
  }
});

/** An iOS library holding one edited video whose original is too large to hand over in memory. */
function hugeLibrary(): { bridge: PlatformBridge; calls: { method: string; args: Record<string, unknown> }[] } {
  const calls: { method: string; args: Record<string, unknown> }[] = [];
  const rejected = (message: string, code: string) => Object.assign(new Error(message), { code });
  return {
    calls,
    bridge: {
      platform: 'ios',
      async call<T>(method: string, args: Record<string, unknown> = {}): Promise<T> {
        calls.push({ method, args });
        switch (method) {
          case METHOD.describe:
            return {
              access: 'authorized',
              found: true,
              mediaType: 'video',
              hasAdjustments: true,
              resources: [
                { type: 'video', mime: 'video/quicktime', name: 'IMG_0002.MOV' },
                { type: 'fullSizeVideo', mime: 'video/quicktime', name: 'FullSizeRender.mov' },
                { type: 'adjustmentData', mime: '', name: 'Adjustments.plist' },
              ],
            } as T;
          case METHOD.adjustment:
            throw rejected('no adjustment data', 'NOT_FOUND');
          case METHOD.export:
            return { tooLarge: true } as T;
          case METHOD.share:
            return { completed: true } as T;
          default:
            throw rejected(`"${method}" is not implemented`, 'UNIMPLEMENTED');
        }
      },
    },
  };
}

test('W1 on iOS: an original above the in-memory limit comes back as a device output that names W1.share', async () => {
  const library = hugeLibrary();
  const input = fromBytes('v.mov', MOV);
  input.platform = library.bridge;
  input.ref = 'v';
  const result = await gate(input, [W1]);

  for (const verdict of [result.unfilter, result.unAi]) {
    assert.equal(verdict.state, 'DETERMINISTIC_COMPLIANCE');
    assert.equal(verdict.deciding.length, 1);
    const finding = verdict.deciding[0] as Finding;
    assert.equal(finding.way, 'W1');
    assert.equal(finding.output, undefined);
    assert.deepEqual(finding.deviceOutput?.method, METHOD.share);
    assert.deepEqual(finding.deviceOutput?.args, { ref: 'v', type: 'video', allowNetwork: false });
    assert.equal(finding.deviceOutput?.mime, 'video/quicktime');
    assert.match(finding.deviceOutput?.note ?? '', /saved by the device itself/);
  }
  // The two findings do not share one args object.
  assert.notEqual(result.unfilter.deciding[0]?.deviceOutput?.args, result.unAi.deciding[0]?.deviceOutput?.args);
  // Nothing was read into memory and nothing was saved by the probe itself.
  assert.deepEqual(library.calls.filter((call) => call.method === METHOD.read || call.method === METHOD.share), []);

  // Saving is the call the finding names, on the bridge the input was asked with.
  const held = result.unfilter.deciding[0]?.deviceOutput as DeviceOutput;
  await library.bridge.call(held.method, { ...held.args });
  assert.deepEqual(library.calls.at(-1), { method: METHOD.share, args: { ref: 'v', type: 'video', allowNetwork: false } });
  // Through a bridge that carries the person's consent, the same call lets Photos download.
  await withNetwork(library.bridge).call(held.method, { ...held.args });
  assert.deepEqual(library.calls.at(-1), { method: METHOD.share, args: { ref: 'v', type: 'video', allowNetwork: true } });
});

// ---- F-0010: basis, reversal, order ------------------------------------------------------------------------------

const RASTER: Raster = {
  width: 3,
  height: 2,
  data: Uint8ClampedArray.from({ length: 3 * 2 * 4 }, (_, i) => (i % 4 === 3 ? 255 : (i * 29) & 0xff)),
};
const EDITS: EditFound[] = [
  { kind: 'tone curve', where: 'the whole picture', measure: 'the histogram has 41 empty levels at even spacing' },
  { kind: 'smoothing', where: 'rows 0 to 1, columns 0 to 2', measure: 'noise variance 0.4 against 3.1 outside' },
];
const FIXED: Method = { name: 'fixed-mathematics', version: '1' };
const LEARNED: Method = { name: 'learned-reversal', version: '2.0', weights: 'ab'.repeat(32) };

function wayWith(id: string, operation: 'unfilter' | 'un-ai', state: State, extra: Partial<Finding>): Way {
  return { id, async probe() { return [{ way: id, operation, state, condition: `${id} condition`, evidence: [`${id} line`], ...extra }]; } };
}

const reversal = (method: Method = FIXED, edits: EditFound[] = EDITS): Partial<Finding> => ({
  basis: 'reversal',
  edits,
  method,
  output: reversalOutput(RASTER, method, edits),
});

test('a reversal is DETERMINISTIC_COMPLIANCE with basis reversal: it carries its output, its edits and its method', async () => {
  for (const method of [FIXED, LEARNED]) {
    const result = await gate(fromBytes('a.jpg', JPEG), [wayWith('W7', 'unfilter', 'DETERMINISTIC_COMPLIANCE', reversal(method))]);
    assert.equal(result.unfilter.state, 'DETERMINISTIC_COMPLIANCE');
    const finding = result.unfilter.deciding[0] as Finding;
    assert.equal(basisOf(finding), 'reversal');
    assert.deepEqual(finding.edits, EDITS);
    assert.deepEqual(finding.method, method);
    assert.equal(finding.output?.mime, REVERSAL_MIME);
    assert.match(finding.output?.note ?? '', /estimate/);
    assert.match(finding.output?.note ?? '', /not the original/);
    assert.match(finding.output?.note ?? '', /not proof of who/);
    // The other operation is untouched by it.
    assert.equal(result.unAi.state, 'NO_DETERMINISTIC_OUTCOME');
  }
});

test('the file of a reversal says inside that fishifry made it, that it is an estimate, by which method and for which edits', () => {
  const output = reversalOutput(RASTER, LEARNED, EDITS);
  const fields = pngText(output.bytes);
  assert.deepEqual(fields, reversalText(LEARNED, EDITS));
  assert.deepEqual(fields[0], { keyword: 'Software', text: MADE_BY });
  const statement = fields[1]?.text ?? '';
  assert.equal(fields[1]?.keyword, 'Description');
  assert.equal(statement, reversalStatement(LEARNED, EDITS));
  assert.match(statement, /^Reversed \(estimate\) by fishifry\. This is not the original\./);
  assert.ok(statement.includes(`Method: learned-reversal 2.0, weights SHA-256 ${'ab'.repeat(32)}.`));
  assert.ok(statement.includes('1. tone curve; where: the whole picture; measured: the histogram has 41 empty levels at even spacing'));
  assert.ok(statement.includes('2. smoothing; where: rows 0 to 1, columns 0 to 2; measured: noise variance 0.4 against 3.1 outside'));
  assert.equal(output.note, reversalNote(LEARNED));
  // The same pixels, method and edits give the same bytes; the statement reads no clock and no device.
  assert.deepEqual(reversalOutput({ ...RASTER, data: Uint8ClampedArray.from(RASTER.data) }, { ...LEARNED }, EDITS.map((e) => ({ ...e }))), output);
  // No edit found means no reversal; a malformed method or edit is refused before a file exists.
  assert.throws(() => reversalOutput(RASTER, FIXED, []), /at least one edit/);
  assert.throws(() => reversalOutput(RASTER, { name: 'm', version: '' }, EDITS), /no version/);
  assert.throws(() => reversalOutput(RASTER, { ...FIXED, weights: 'AB'.repeat(32) }, EDITS), /SHA-256/);
  assert.throws(() => reversalOutput(RASTER, FIXED, [{ kind: 'k', where: ' ', measure: 'm' }]), /where in the picture/);
});

test('a reversal lacking its output, an edit or a method, or whose file does not say what it is, is a failed way and never a return', async () => {
  const good = reversal();
  const plainPng: Output = { bytes: encodeRaster(RASTER), mime: REVERSAL_MIME, note: 'Reversed (estimate).' };
  const otherMethod = reversalOutput(RASTER, LEARNED, EDITS);
  const otherEdits = reversalOutput(RASTER, FIXED, [EDITS[0] as EditFound]);
  const cases: [Partial<Finding>, RegExp][] = [
    [{ ...good, output: undefined }, /states a reversal and returns no output/],
    [{ basis: 'reversal', edits: EDITS, method: FIXED, deviceOutput: HELD }, /states a reversal and returns no output in memory/],
    [{ ...good, edits: undefined }, /states a reversal and names no edit/],
    [{ ...good, edits: [] }, /states a reversal and names no edit/],
    [{ ...good, method: undefined }, /states a reversal and names no method/],
    [{ ...good, edits: [{ kind: 'k', where: 'w' } as unknown as EditFound] }, /does not say what was measured/],
    [{ ...good, edits: 'tone curve' as unknown as EditFound[] }, /edits are not a list/],
    [{ ...good, method: { name: '', version: '1' } }, /a method has no name/],
    [{ ...good, method: { ...FIXED, weights: 'abc' } }, /not a SHA-256/],
    // The file must say what the finding says: a bare PNG, a JPEG, another method's or other edits' statement do not.
    [{ ...good, output: plainPng }, /does not state that it was made by fishifry/],
    [{ ...good, output: { bytes: JPEG, mime: 'image/jpeg', note: 'an estimate' } }, /written as image\/png by the fixed encoder/],
    [{ ...good, output: otherMethod }, /does not state that it is an estimate, by which method and for which edits/],
    [{ ...good, output: otherEdits }, /does not state that it is an estimate, by which method and for which edits/],
    [{ ...good, output: { ...(good.output as Output), note: 'the original' } }, /note of a reversal does not call it an estimate/],
  ];
  for (const [extra, message] of cases) {
    const result = await gate(fromBytes('a.jpg', JPEG), [wayWith('W8', 'unfilter', 'DETERMINISTIC_COMPLIANCE', extra)]);
    for (const verdict of [result.unfilter, result.unAi]) {
      assert.equal(verdict.state, 'NO_DETERMINISTIC_OUTCOME', String(message));
      for (const finding of verdict.findings) {
        assert.equal(finding.output, undefined);
        assert.equal(finding.basis, undefined);
      }
    }
    assert.match(result.unfilter.deciding[0]?.condition ?? '', /^Way W8 failed/);
    assert.match(result.unfilter.deciding[0]?.condition ?? '', message);
  }
});

test('a basis comes only with DETERMINISTIC_COMPLIANCE and agrees with what is returned', async () => {
  const bytes: Output = { bytes: JPEG, mime: 'image/jpeg', note: 'the earlier file' };
  const failing: [State, Partial<Finding>, RegExp][] = [
    ['NO_DETERMINISTIC_OUTCOME', { basis: 'record' }, /states a basis with state NO_DETERMINISTIC_OUTCOME/],
    ['DETERMINISTIC_VIOLATION', { basis: 'record' }, /states a basis with state DETERMINISTIC_VIOLATION/],
    ['INVALID_INPUT', { basis: 'original' }, /states a basis with state INVALID_INPUT/],
    ['DETERMINISTIC_COMPLIANCE', { basis: 'guess' as unknown as 'record' }, /names basis guess/],
    ['DETERMINISTIC_COMPLIANCE', { basis: 'original' }, /states basis 'original' and returns no file/],
    ['DETERMINISTIC_COMPLIANCE', { basis: 'record', output: bytes }, /states basis 'record' and returns a file/],
    ['DETERMINISTIC_COMPLIANCE', { basis: 'record', deviceOutput: HELD }, /states basis 'record' and returns a file/],
  ];
  for (const [state, extra, message] of failing) {
    const result = await gate(fromBytes('a.jpg', JPEG), [wayWith('W9', 'unfilter', state, extra)]);
    assert.equal(result.unfilter.state, 'NO_DETERMINISTIC_OUTCOME', String(message));
    assert.match(result.unfilter.deciding[0]?.condition ?? '', message);
  }
  const holding: [Partial<Finding>, string][] = [
    [{}, 'record'],
    [{ basis: 'record' }, 'record'],
    [{ output: bytes }, 'original'],
    [{ basis: 'original', output: bytes }, 'original'],
    [{ deviceOutput: HELD }, 'original'],
    [{ basis: 'original', deviceOutput: HELD }, 'original'],
  ];
  for (const [extra, basis] of holding) {
    const result = await gate(fromBytes('a.jpg', JPEG), [wayWith('W9', 'unfilter', 'DETERMINISTIC_COMPLIANCE', extra)]);
    assert.equal(result.unfilter.state, 'DETERMINISTIC_COMPLIANCE');
    assert.equal(basisOf(result.unfilter.deciding[0] as Finding), basis);
  }
  // Only a successful finding has a basis.
  const none = await gate(fromBytes('a.jpg', JPEG), []);
  assert.equal(basisOf(none.unfilter.deciding[0] as Finding), undefined);
  assert.deepEqual(BASES, ['original', 'record', 'reversal']);
});

test('edits and a method may come with any state: a way that finds an edit it cannot reverse says so, and nothing is returned', async () => {
  const found = { edits: [EDITS[0] as EditFound], method: FIXED, requirement: 'a method that can reverse this edit' };
  const result = await gate(fromBytes('a.jpg', JPEG), [wayWith('W7', 'unfilter', 'NO_DETERMINISTIC_OUTCOME', found)]);
  assert.equal(result.unfilter.state, 'NO_DETERMINISTIC_OUTCOME');
  assert.deepEqual(result.unfilter.deciding[0]?.edits, [EDITS[0]]);
  assert.deepEqual(result.unfilter.deciding[0]?.method, FIXED);
  assert.equal(result.unfilter.deciding[0]?.output, undefined);
  // Malformed, they fail the way whatever the state.
  const broken = await gate(fromBytes('a.jpg', JPEG), [wayWith('W7', 'unfilter', 'NO_DETERMINISTIC_OUTCOME', { edits: [{ kind: '', where: 'w', measure: 'm' }] })]);
  assert.match(broken.unfilter.deciding[0]?.condition ?? '', /an edit names no kind/);
});

test('successful findings are kept in the order original, record, reversal, and in way order within each', async () => {
  const bytes = (note: string): Output => ({ bytes: JPEG, mime: 'image/jpeg', note });
  const ok = 'DETERMINISTIC_COMPLIANCE';
  const ways: Way[] = [
    wayWith('W10', 'unfilter', 'NO_DETERMINISTIC_OUTCOME', {}),
    wayWith('W9', 'unfilter', ok, { basis: 'original', output: bytes('the earlier copy') }),
    wayWith('W8', 'unfilter', ok, reversal(LEARNED)),
    wayWith('W7', 'unfilter', ok, reversal(FIXED)),
    wayWith('W5', 'unfilter', ok, {}),
    wayWith('W2', 'unfilter', ok, { output: bytes('the embedded original') }),
    wayWith('W1', 'unfilter', ok, { basis: 'record' }),
  ];
  const result = await gate(fromBytes('a.jpg', JPEG), ways);
  assert.equal(result.unfilter.state, 'DETERMINISTIC_COMPLIANCE');
  assert.deepEqual(
    result.unfilter.deciding.map((f) => `${f.way} ${basisOf(f)}`),
    ['W2 original', 'W9 original', 'W1 record', 'W5 record', 'W7 reversal', 'W8 reversal'],
  );
  // Every finding, the unsuccessful one included, stays in way order.
  assert.deepEqual(result.unfilter.findings.map((f) => f.way), ['W1', 'W2', 'W5', 'W7', 'W8', 'W9', 'W10']);
  // The same ways handed over in another order give the same answer.
  const again = await gate(fromBytes('a.jpg', JPEG), [...ways].reverse());
  assert.deepEqual(again.unfilter.deciding.map((f) => f.way), result.unfilter.deciding.map((f) => f.way));
});
