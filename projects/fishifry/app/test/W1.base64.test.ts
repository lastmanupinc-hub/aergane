// The base64 decoder W1 uses for ranges sent by the device side. Vectors are RFC 4648's and fixed bytes.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeBase64 } from '../src/ways/W1/base64.ts';

function ascii(bytes: Uint8Array): string {
  return String.fromCharCode(...bytes);
}

test('RFC 4648 test vectors', () => {
  const vectors: [string, string][] = [
    ['', ''],
    ['Zg==', 'f'],
    ['Zm8=', 'fo'],
    ['Zm9v', 'foo'],
    ['Zm9vYg==', 'foob'],
    ['Zm9vYmE=', 'fooba'],
    ['Zm9vYmFy', 'foobar'],
  ];
  for (const [encoded, plain] of vectors) assert.equal(ascii(decodeBase64(encoded)), plain);
});

test('every byte value, and the two characters past the letters and digits', () => {
  const all = new Uint8Array(256);
  for (let i = 0; i < 256; i += 1) all[i] = i;
  assert.deepEqual(decodeBase64(Buffer.from(all).toString('base64')), all);
  assert.deepEqual(decodeBase64('+/+/'), Uint8Array.from([0xfb, 0xff, 0xbf]));
});

test('anything that is not canonical padded base64 is refused', () => {
  assert.throws(() => decodeBase64('Zm9'), /multiple of 4/);
  assert.throws(() => decodeBase64('Zm9v\n'), /multiple of 4/);
  assert.throws(() => decodeBase64('Zm=v'), /invalid character/);
  assert.throws(() => decodeBase64('Zm9-'), /invalid character/);
  assert.throws(() => decodeBase64('Zm9\u00e9'), /invalid character/);
  assert.throws(() => decodeBase64('===='), /invalid character/);
});
