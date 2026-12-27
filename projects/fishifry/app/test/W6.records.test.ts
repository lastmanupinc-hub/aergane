// W6 record readers. Every vector is built here from bytes; nothing is read from disk and nothing is random.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RECORD_LIMIT, readAdjustmentRecord, readLayer, readTakeoutSidecar } from '../src/ways/W6/records.ts';
import type { ExportEntry } from '../src/ways/W6/types.ts';

function entry(path: string, bytes: Uint8Array, claimedSize = bytes.length): ExportEntry {
  return {
    path,
    size: claimedSize,
    async read(offset, length) {
      return bytes.subarray(Math.min(offset, bytes.length), Math.min(bytes.length, offset + length));
    },
  };
}

function utf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

test('a Takeout record gives its title and times, and is an item record only with a title and a time', async () => {
  const record = utf8(JSON.stringify({
    title: 'IMG_0001.jpg',
    description: '',
    creationTime: { timestamp: '1714560000', formatted: '1 May 2024, 10:40:00 UTC' },
    photoTakenTime: { timestamp: '1714550000', formatted: '1 May 2024, 07:53:20 UTC' },
    url: 'https://photos.google.com/photo/x',
  }));
  assert.deepEqual(await readTakeoutSidecar(entry('IMG_0001.jpg.supplemental-metadata.json', record)), {
    read: true,
    photosRecord: true,
    title: 'IMG_0001.jpg',
    photoTakenTime: '1714550000',
    creationTime: '1714560000',
  });
  assert.deepEqual(await readTakeoutSidecar(entry('x.json', utf8('{"title":"only a title"}'))), {
    read: true,
    photosRecord: false,
    title: 'only a title',
  });
  // A byte-order mark in front does not stop it.
  const withMark = Uint8Array.from([0xef, 0xbb, 0xbf, ...utf8('{"title":"a.jpg","creationTime":{"timestamp":1}}')]);
  assert.deepEqual(await readTakeoutSidecar(entry('a.jpg.json', withMark)), {
    read: true,
    photosRecord: true,
    title: 'a.jpg',
    creationTime: '1',
  });
});

test('a Takeout record that is not JSON, not an object, too large or cut short is not read', async () => {
  assert.deepEqual(await readTakeoutSidecar(entry('a.json', utf8('not json'))), { read: false, reason: 'not JSON' });
  assert.deepEqual(await readTakeoutSidecar(entry('a.json', utf8('[1,2]'))), { read: false, reason: 'JSON, but not an object' });
  const large = await readTakeoutSidecar(entry('a.json', utf8('{}'), RECORD_LIMIT + 1));
  assert.equal(large.read, false);
  assert.match(large.read ? '' : large.reason, /larger than 1048576: not read/);
  const cut = await readTakeoutSidecar(entry('a.json', utf8('{}'), 10));
  assert.deepEqual(cut, { read: false, reason: '2 of 10 bytes could be read' });
});

const AAE = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>adjustmentBaseVersion</key>
	<integer>0</integer>
	<key>adjustmentData</key>
	<data>
	AAAA
	</data>
	<key>adjustmentEditorBundleID</key>
	<string>com.apple.mobileslideshow</string>
	<key>adjustmentFormatIdentifier</key>
	<string>com.apple.photo</string>
	<key>adjustmentFormatVersion</key>
	<string>1.4</string>
	<key>adjustmentTimestamp</key>
	<date>2024-05-01T10:40:00Z</date>
</dict>
</plist>
`;

test('an adjustment record gives its format, editor, base version and time', async () => {
  assert.deepEqual(await readAdjustmentRecord(entry('IMG_1234.AAE', utf8(AAE))), {
    read: true,
    encoding: 'xml',
    keys: 5,
    formatIdentifier: 'com.apple.photo',
    formatVersion: '1.4',
    editorBundleId: 'com.apple.mobileslideshow',
    baseVersion: '0',
    timestamp: '2024-05-01T10:40:00Z',
  });
});

test('an adjustment record in binary form is recognised and not read further; other files are not property lists', async () => {
  const binary = Uint8Array.from([...utf8('bplist00'), 0xd1, 0x01, 0x02]);
  assert.deepEqual(await readAdjustmentRecord(entry('IMG_1.AAE', binary)), { read: true, encoding: 'binary' });
  assert.deepEqual(await readAdjustmentRecord(entry('IMG_1.AAE', utf8('hello'))), { read: false, reason: 'not a property list' });
  assert.deepEqual(await readAdjustmentRecord(entry('IMG_1.AAE', utf8('<plist version="1.0"><dict/></plist>'))), {
    read: true,
    encoding: 'xml',
    keys: 0,
  });
  const escaped = '<plist><dict><key>adjustmentFormatIdentifier</key><string>a&amp;b</string></dict></plist>';
  const record = await readAdjustmentRecord(entry('IMG_1.AAE', utf8(escaped)));
  assert.equal(record.read && record.encoding === 'xml' ? record.formatIdentifier : '', 'a&b');
});

function png(width: number, height: number, colourType: number): Uint8Array {
  const u32 = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
  return Uint8Array.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ...u32(13), 0x49, 0x48, 0x44, 0x52,
    ...u32(width), ...u32(height), 8, colourType, 0, 0, 0,
    0, 0, 0, 0,
  ]);
}

test('a PNG layer gives its size and whether its colour type carries alpha', async () => {
  assert.deepEqual(await readLayer(entry('x-overlay.png', png(1080, 1920, 6))), {
    read: true, width: 1080, height: 1920, colourType: 6, alpha: true,
  });
  assert.deepEqual(await readLayer(entry('x-overlay.png', png(4, 4, 2))), {
    read: true, width: 4, height: 4, colourType: 2, alpha: false,
  });
  assert.deepEqual(await readLayer(entry('x-overlay.png', Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]))), {
    read: false, reason: 'not a PNG',
  });
  const noHeader = png(1, 1, 6);
  noHeader[12] = 0x74; // 'tHDR'
  assert.deepEqual(await readLayer(entry('x-overlay.png', noHeader)), {
    read: false, reason: 'a PNG without a leading IHDR chunk',
  });
});
