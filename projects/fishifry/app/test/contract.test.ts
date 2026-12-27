// The contract addendum F-0009: a returned original may stay on the device side (Finding.deviceOutput).
// The gate's rule for it, and W1's oversize answer, on fixed vectors. Nothing is random.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gate } from '../src/core/gate.ts';
import { fromBytes } from '../src/core/input.ts';
import type { DeviceOutput, Finding, PlatformBridge, State, Way } from '../src/core/types.ts';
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
