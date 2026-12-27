// The bridge to the device and the writer of returned bytes, with a Capacitor made in the test.
// What a way reaches on Android, on iOS and on the web (nothing), and what a refusal looks like.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PLUGINS, deviceFrom, route } from '../src/platform/bridge.ts';
import type { CapacitorLike } from '../src/platform/bridge.ts';
import { WRITE_CHUNK, dismissed, messageOf, toBase64, writeInPieces } from '../src/platform/write.ts';
import { METHOD as W1_METHOD } from '../src/ways/W1/index.ts';

type Call = { plugin: string; method: string; args: Record<string, unknown> };

function capacitor(platform: string, native: boolean, available: readonly string[], calls: Call[] = []): CapacitorLike {
  return {
    getPlatform: () => platform,
    isNativePlatform: () => native,
    isPluginAvailable: (name) => available.includes(name),
    registerPlugin<T>(name: string): T {
      // As Capacitor's own plugin object: every property answers with a method, `then` included.
      return new Proxy({}, {
        get: (_target, method) => async (args: Record<string, unknown>) => {
          calls.push({ plugin: name, method: String(method), args });
          if (!available.includes(name)) throw Object.assign(new Error(`"${name}" plugin is not implemented on ${platform}`), { code: 'UNIMPLEMENTED' });
          if (method === 'refuse') throw { message: 'the device said no', code: 'DENIED' };
          return { plugin: name, method: String(method) };
        },
      }) as T;
    },
  };
}

test('the mapping: W1 lives on iOS alone, W4 on both shells, each under its registered plugin name', () => {
  assert.deepEqual(PLUGINS, {
    W1: { plugin: 'FishifryW1', platforms: ['ios'] },
    W4: { plugin: 'FishifryW4', platforms: ['android', 'ios'] },
  });
  assert.deepEqual(route('W1.pick', 'ios'), { plugin: 'FishifryW1', method: 'pick' });
  assert.deepEqual(route('W4.captureStill', 'android'), { plugin: 'FishifryW4', method: 'captureStill' });
  assert.deepEqual(route('W1.pick', 'android'), { refused: '"W1.pick" has no device side on android', code: 'UNAVAILABLE' });
  for (const unknown of ['W9.pick', 'pick', 'W1.', '', 'constructor.name', '__proto__.x']) {
    const to = route(unknown, 'ios');
    assert.ok('refused' in to && to.code === 'UNKNOWN_METHOD', unknown);
  }
  const renamed = route('W1.pick', 'ios', { W1: { plugin: 'Other', platforms: ['ios'], methods: { pick: 'choose' } } });
  assert.deepEqual(renamed, { plugin: 'Other', method: 'choose' });
});

test('every bridge method the ways call has a route on the platforms that carry its plugin', () => {
  for (const method of Object.values(W1_METHOD)) assert.ok('plugin' in route(method, 'ios'), method);
  // W4 writes its bridge methods where it calls them; they are read from its source.
  const source = readFileSync(new URL('../src/ways/W4/capture.ts', import.meta.url), 'utf8');
  const w4 = [...new Set([...source.matchAll(/'(W4\.[A-Za-z]+)'/g)].map((match) => match[1] as string))].sort();
  assert.deepEqual(w4, ['W4.capabilities', 'W4.captureStill', 'W4.discard', 'W4.read']);
  for (const method of w4) {
    assert.ok('plugin' in route(method, 'ios'), method);
    assert.ok('plugin' in route(method, 'android'), method);
  }
});

test('on the web, and on any platform that is not Android or iOS, there is no device', () => {
  assert.equal(deviceFrom(capacitor('web', false, [])), undefined);
  assert.equal(deviceFrom(capacitor('electron', true, [])), undefined);
});

test('on iOS both plugins are reached; arguments are passed as a copy and the answer comes back as given', async () => {
  const calls: Call[] = [];
  const device = deviceFrom(capacitor('ios', true, ['FishifryW1', 'FishifryW4'], calls));
  assert.ok(device);
  assert.equal(device.platform, 'ios');
  assert.equal(device.bridge.platform, 'ios');
  assert.equal(device.has('W1'), true);
  assert.equal(device.has('W4'), true);
  assert.equal(device.has('W9'), false);
  assert.equal(device.has('toString'), false);
  const args = { token: 't1' };
  assert.deepEqual(await device.bridge.call('W1.describe', args), { plugin: 'FishifryW1', method: 'describe' });
  assert.deepEqual(await device.bridge.call('W4.capabilities'), { plugin: 'FishifryW4', method: 'capabilities' });
  assert.deepEqual(calls, [
    { plugin: 'FishifryW1', method: 'describe', args: { token: 't1' } },
    { plugin: 'FishifryW4', method: 'capabilities', args: {} },
  ]);
  assert.notEqual(calls[0]?.args, args);
});

test('on Android W1 has no device side: the call is refused with a code and never reaches a plugin', async () => {
  const calls: Call[] = [];
  const device = deviceFrom(capacitor('android', true, ['FishifryW4'], calls));
  assert.ok(device);
  assert.equal(device.has('W1'), false);
  assert.equal(device.has('W4'), true);
  await assert.rejects(device.bridge.call('W1.pick'), { code: 'UNAVAILABLE' });
  await assert.rejects(device.bridge.call('W7.invert'), { code: 'UNKNOWN_METHOD' });
  assert.deepEqual(calls, []);
  assert.deepEqual(await device.bridge.call('W4.read', { token: 'x', offset: 0, length: 4 }), { plugin: 'FishifryW4', method: 'read' });
});

test('a rejection from the native side is passed on as it is, so its code reaches the way', async () => {
  const device = deviceFrom(capacitor('ios', true, ['FishifryW1']));
  assert.ok(device);
  await assert.rejects(device.bridge.call('W1.refuse'), (error: unknown) => {
    assert.deepEqual(error, { message: 'the device said no', code: 'DENIED' });
    return true;
  });
  // A shell built without the plugin: Capacitor's own refusal, with its code.
  assert.equal(device.has('W4'), false);
  await assert.rejects(device.bridge.call('W4.capabilities'), { code: 'UNIMPLEMENTED' });
});

test('a plugin object without the method, or a registration that throws, is a rejection and never an exception', async () => {
  const bare: CapacitorLike = {
    getPlatform: () => 'android',
    isNativePlatform: () => true,
    isPluginAvailable: () => true,
    registerPlugin: <T>() => ({}) as T,
  };
  const device = deviceFrom(bare);
  assert.ok(device);
  const pending = device.bridge.call('W4.captureStill');
  assert.ok(pending instanceof Promise);
  await assert.rejects(pending, { code: 'UNIMPLEMENTED' });
  const throwing = deviceFrom({ ...bare, registerPlugin: () => { throw new Error('no bridge'); } });
  await assert.rejects((throwing as NonNullable<typeof throwing>).bridge.call('W4.captureStill'), /no bridge/);
});

test('base64 as the filesystem plugin expects it, for every length around a group of three', () => {
  for (let length = 0; length <= 10; length += 1) {
    const bytes = Uint8Array.from({ length }, (_, i) => (i * 67 + 250) & 0xff);
    assert.equal(toBase64(bytes), Buffer.from(bytes).toString('base64'), `length ${length}`);
  }
  const long = Uint8Array.from({ length: 20_000 }, (_, i) => (i * 31 + 7) & 0xff);
  assert.equal(toBase64(long), Buffer.from(long).toString('base64'));
});

function recorder() {
  const calls: { call: string; path: string; data: string; directory: string }[] = [];
  return {
    calls,
    writer: {
      writeFile: async (options: { path: string; data: string; directory: string }) => {
        calls.push({ call: 'write', ...options });
        return { uri: `file:///cache/${options.path}` };
      },
      appendFile: async (options: { path: string; data: string; directory: string }) => {
        calls.push({ call: 'append', ...options });
      },
    },
    written(): Buffer {
      // Each piece is decoded by itself, as the native side does, and the pieces are joined.
      return Buffer.concat(calls.map((call) => Buffer.from(call.data, 'base64')));
    },
  };
}

test('returned bytes are written a piece at a time and arrive whole', async () => {
  const bytes = Uint8Array.from({ length: 20 }, (_, i) => 200 + i);
  const pieces = recorder();
  const uri = await writeInPieces(pieces.writer, bytes, 'a.jpg', 'CACHE', 6);
  assert.equal(uri, 'file:///cache/a.jpg');
  assert.deepEqual(pieces.calls.map((call) => call.call), ['write', 'append', 'append', 'append']);
  for (const call of pieces.calls.slice(0, -1)) assert.doesNotMatch(call.data, /=/);
  assert.deepEqual([...pieces.written()], [...bytes]);
  for (const call of pieces.calls) assert.deepEqual([call.path, call.directory], ['a.jpg', 'CACHE']);

  const exact = recorder();
  await writeInPieces(exact.writer, bytes.subarray(0, 12), 'b.jpg', 'CACHE', 6);
  assert.deepEqual(exact.calls.map((call) => call.call), ['write', 'append']);
  assert.deepEqual([...exact.written()], [...bytes.subarray(0, 12)]);

  const empty = recorder();
  await writeInPieces(empty.writer, new Uint8Array(0), 'c.jpg', 'CACHE');
  assert.deepEqual(empty.calls, [{ call: 'write', path: 'c.jpg', data: '', directory: 'CACHE' }]);

  assert.equal(WRITE_CHUNK % 3, 0);
  for (const bad of [0, 4, 1.5, -3]) {
    await assert.rejects(writeInPieces(recorder().writer, bytes, 'd.jpg', 'CACHE', bad), /multiple of 3/);
  }
});

test('a failed piece stops the writing and the failure reaches the caller', async () => {
  const pieces = recorder();
  const failing = { ...pieces.writer, appendFile: async () => { throw new Error('no space left'); } };
  await assert.rejects(writeInPieces(failing, new Uint8Array(10), 'e.jpg', 'CACHE', 3), /no space left/);
  assert.equal(pieces.calls.length, 1);
});

test('a closed share sheet is not a failure; anything else is', () => {
  assert.equal(dismissed(new Error('Share canceled')), true);
  assert.equal(dismissed({ message: 'Share cancelled' }), true);
  assert.equal(dismissed(new Error('Share API not available in this browser')), false);
  assert.equal(dismissed(new Error('no space left')), false);
  assert.equal(dismissed(undefined), false);
});

test('the message of whatever was thrown', () => {
  assert.equal(messageOf(new Error('plain')), 'plain');
  assert.equal(messageOf({ message: 'from the native side', code: 'X' }), 'from the native side');
  assert.equal(messageOf('text'), 'text');
  assert.equal(messageOf({ message: '' }), '[object Object]');
  assert.equal(messageOf(undefined), 'undefined');
});
