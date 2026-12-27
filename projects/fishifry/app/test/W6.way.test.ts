// W6 through the gate. Every export folder is built here from bytes; nothing is read from disk, nothing is random.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gate } from '../src/core/gate.ts';
import { fromBytes } from '../src/core/input.ts';
import type { Finding, GateResult, MediaInput } from '../src/core/types.ts';
import { LAYOUTS, createWay, entryFromFile, exportSetFor, way, withExportSet } from '../src/ways/W6/index.ts';
import type { ExportEntry, Layout, LayoutId, PickedFile } from '../src/ways/W6/index.ts';

function utf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function jpeg(marker: number): Uint8Array {
  return Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, marker, 0xff, 0xd9]);
}

function mp4(marker: number): Uint8Array {
  const ascii = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
  return Uint8Array.from([0, 0, 0, 20, ...ascii('ftyp'), ...ascii('isom'), 0, 0, 0, 0, ...ascii('mp42'), 0, 0, 0, 9, ...ascii('free'), marker]);
}

function png(colourType: number): Uint8Array {
  return Uint8Array.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52,
    0, 0, 0x04, 0x38, 0, 0, 0x07, 0x80, 8, colourType, 0, 0, 0, 0, 0, 0, 0,
  ]);
}

function entry(path: string, bytes: Uint8Array): ExportEntry {
  return {
    path,
    size: bytes.length,
    async read(offset, length) {
      return bytes.subarray(Math.min(offset, bytes.length), Math.min(bytes.length, offset + length));
    },
  };
}

type Files = Record<string, Uint8Array>;

function pick(files: Files, self: string): MediaInput {
  const name = self.slice(self.lastIndexOf('/') + 1);
  const entries = Object.keys(files).map((path) => entry(path, files[path] as Uint8Array));
  return withExportSet(fromBytes(name, files[self] as Uint8Array), { self, entries });
}

function stated(...ids: LayoutId[]): Record<LayoutId, Layout> {
  const table = { ...LAYOUTS };
  for (const id of ids) {
    table[id] = { ...LAYOUTS[id], record: { stated: true, basis: 'a statement made for this test' } };
  }
  return table;
}

function w6(result: GateResult): { unfilter: Finding[]; unAi: Finding[] } {
  return {
    unfilter: result.unfilter.findings.filter((f) => f.way === 'W6'),
    unAi: result.unAi.findings.filter((f) => f.way === 'W6'),
  };
}

const SIDECAR = utf8(JSON.stringify({
  title: 'IMG_0001.jpg',
  creationTime: { timestamp: '1714560000' },
  photoTakenTime: { timestamp: '1714550000' },
}));

const TAKEOUT: Files = {
  'Takeout/Google Photos/Photos from 2024/IMG_0001.jpg': jpeg(1),
  'Takeout/Google Photos/Photos from 2024/IMG_0001-edited.jpg': jpeg(2),
  'Takeout/Google Photos/Photos from 2024/IMG_0001.jpg.supplemental-metadata.json': SIDECAR,
  'Takeout/Google Photos/Photos from 2023/IMG_0001.jpg': jpeg(3),
};
const EDITED = 'Takeout/Google Photos/Photos from 2024/IMG_0001-edited.jpg';
const ORIGINAL = 'Takeout/Google Photos/Photos from 2024/IMG_0001.jpg';

test('as shipped, no layout is marked as stated: every pairing is evidence, not proof', () => {
  for (const layout of Object.values(LAYOUTS)) {
    assert.equal(layout.record.stated, false, layout.id);
    assert.ok(layout.record.basis.length > 0);
  }
  assert.equal(way.id, 'W6');
});

test('without the files chosen beside it the way has nothing to say and the gate answers for itself', async () => {
  const result = await gate(fromBytes('IMG_0001-edited.jpg', jpeg(2)), [way]);
  assert.deepEqual(result.probed, ['W6']);
  assert.deepEqual(w6(result), { unfilter: [], unAi: [] });
  assert.equal(result.unfilter.state, 'NO_DETERMINISTIC_OUTCOME');
  assert.equal(result.unfilter.deciding[0]?.way, 'gate');
});

test('a file that follows no export naming gets no finding even inside a set', async () => {
  const files: Files = { 'folder/holiday.jpg': jpeg(1), 'folder/other.jpg': jpeg(2) };
  const result = await gate(pick(files, 'folder/holiday.jpg'), [way]);
  assert.deepEqual(w6(result), { unfilter: [], unAi: [] });
});

test('Takeout edited copy, as shipped: NO_DETERMINISTIC_OUTCOME for both operations, with the pair as evidence and no output', async () => {
  const result = await gate(pick(TAKEOUT, EDITED), [way]);
  for (const verdict of [result.unfilter, result.unAi]) {
    assert.equal(verdict.state, 'NO_DETERMINISTIC_OUTCOME');
    assert.equal(verdict.deciding.length, 1);
    const finding = verdict.deciding[0] as Finding;
    assert.equal(finding.way, 'W6');
    assert.equal(finding.output, undefined);
    assert.match(finding.condition, /follows the naming of an edited copy in a Google Photos export from Google Takeout, beside "IMG_0001\.jpg"/);
    assert.match(finding.condition, /Google does not document that naming/);
    assert.match(finding.condition, /the names alone do not prove which came first/);
    assert.match(finding.requirement ?? '', /Google's own statement of this naming/);
    assert.match(finding.requirement ?? '', /Google holds that/);
    assert.match(finding.requirement ?? '', /tap Edit … Revert/);
    assert.deepEqual(finding.evidence, [
      'export layout, by naming: a Google Photos export from Google Takeout: "<name>-edited.<ext>" beside "<name>.<ext>" and "<name>.<ext>.supplemental-metadata.json"',
      `this file: ${EDITED}, by that naming an edited copy`,
      `named as the earlier file: ${ORIGINAL}, 14 bytes, JPEG start-of-image marker FF D8 FF`,
      'record beside it: Takeout/Google Photos/Photos from 2024/IMG_0001.jpg.supplemental-metadata.json, title "IMG_0001.jpg" (the earlier file\'s name: yes); photoTakenTime 1714550000; creationTime 1714560000; it names no edited file',
      `the naming is known from: ${LAYOUTS['google-takeout'].record.basis}`,
      'stated by Google or by the export itself: no',
    ]);
  }
  assert.match(result.unAi.deciding[0]?.condition ?? '', /Nothing in the export says whether the edit was an AI step/);
  assert.doesNotMatch(result.unfilter.deciding[0]?.condition ?? '', /AI step/);
});

test('Takeout edited copy, with the record stated: COMPLIANCE, and the output is the sibling byte for byte', async () => {
  const result = await gate(pick(TAKEOUT, EDITED), [createWay(stated('google-takeout'))]);
  for (const verdict of [result.unfilter, result.unAi]) {
    assert.equal(verdict.state, 'DETERMINISTIC_COMPLIANCE');
    const finding = verdict.deciding[0] as Finding;
    assert.deepEqual(Array.from(finding.output?.bytes ?? []), Array.from(jpeg(1)));
    assert.equal(finding.output?.mime, 'image/jpeg');
    assert.equal(finding.output?.note, `the file as it was before the edit, from ${ORIGINAL}`);
    assert.match(finding.condition, /The export records "IMG_0001\.jpg" as the file this edited copy was made from/);
    assert.equal(finding.requirement, undefined);
    assert.equal(finding.evidence.at(-1), 'stated by Google or by the export itself: yes');
  }
});

test('the file in another folder with the same name is never taken as the sibling', async () => {
  const files: Files = {
    'Takeout/Google Photos/Photos from 2024/IMG_0001-edited.jpg': jpeg(2),
    'Takeout/Google Photos/Photos from 2023/IMG_0001.jpg': jpeg(3),
  };
  const result = await gate(pick(files, EDITED), [createWay(stated('google-takeout'))]);
  assert.equal(result.unfilter.state, 'NO_DETERMINISTIC_OUTCOME');
  const finding = result.unfilter.deciding[0] as Finding;
  assert.match(finding.condition, /the file it would have been made from \("IMG_0001\.<extension>"\) is not among the files chosen/);
  assert.match(finding.requirement ?? '', /choose the whole folder/);
  assert.equal(finding.output, undefined);
});

test('even with the record stated: several candidates, or an unreadable one, give no output', async () => {
  const dir = 'Takeout/Google Photos/Photos from 2024/';
  const several: Files = { [`${dir}a-edited.jpg`]: jpeg(2), [`${dir}a.heic`]: jpeg(1), [`${dir}a.png`]: png(6) };
  const a = await gate(pick(several, `${dir}a-edited.jpg`), [createWay(stated('google-takeout'))]);
  assert.equal(a.unfilter.state, 'NO_DETERMINISTIC_OUTCOME');
  assert.match(a.unfilter.deciding[0]?.condition ?? '', /more than one file here has the name of the file it was made from \("a\.heic", "a\.png"\)/);

  const unreadable: Files = { [`${dir}a-edited.jpg`]: jpeg(2), [`${dir}a.jpg`]: utf8('this is not a picture') };
  const b = await gate(pick(unreadable, `${dir}a-edited.jpg`), [createWay(stated('google-takeout'))]);
  assert.equal(b.unfilter.state, 'NO_DETERMINISTIC_OUTCOME');
  assert.match(b.unfilter.deciding[0]?.condition ?? '', /"a\.jpg"\) is not a readable picture or video/);
  assert.equal(b.unfilter.deciding[0]?.output, undefined);
});

test('the earlier file of a pair is never returned as proven unfiltered, stated or not', async () => {
  for (const table of [LAYOUTS, stated('google-takeout')]) {
    const result = await gate(pick(TAKEOUT, ORIGINAL), [createWay(table)]);
    for (const verdict of [result.unfilter, result.unAi]) {
      assert.equal(verdict.state, 'NO_DETERMINISTIC_OUTCOME');
      const finding = verdict.deciding[0] as Finding;
      assert.match(finding.condition, /follows the naming of the file as it was before the edit/);
      assert.match(finding.condition, /the edited copy is kept beside it \("IMG_0001-edited\.jpg"\)/);
      assert.match(finding.condition, /Nothing in the export records what was done to this file before it was added to the library/);
      assert.match(finding.requirement ?? '', /the device or app that made it holds that/);
      assert.equal(finding.output, undefined);
    }
  }
});

test('Takeout video pair with the record stated returns the earlier video', async () => {
  const dir = 'Takeout/Google Photos/Photos from 2024/';
  const files: Files = { [`${dir}VID_7.mp4`]: mp4(1), [`${dir}VID_7-edited.mp4`]: mp4(2) };
  const result = await gate(pick(files, `${dir}VID_7-edited.mp4`), [createWay(stated('google-takeout'))]);
  assert.equal(result.container?.kind, 'video');
  assert.equal(result.unfilter.state, 'DETERMINISTIC_COMPLIANCE');
  assert.equal(result.unfilter.deciding[0]?.output?.mime, 'video/mp4');
  assert.deepEqual(Array.from(result.unfilter.deciding[0]?.output?.bytes ?? []), Array.from(mp4(1)));
});

const AAE = utf8(
  '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict>' +
  '<key>adjustmentBaseVersion</key><integer>0</integer>' +
  '<key>adjustmentEditorBundleID</key><string>com.apple.mobileslideshow</string>' +
  '<key>adjustmentFormatIdentifier</key><string>com.apple.photo</string>' +
  '<key>adjustmentFormatVersion</key><string>1.4</string>' +
  '<key>adjustmentTimestamp</key><date>2024-05-01T10:40:00Z</date></dict></plist>',
);

test('Apple device import, as shipped: the pair and the adjustment record are evidence; the requirement quotes Apple\'s route', async () => {
  const files: Files = {
    'DCIM/100APPLE/IMG_1234.HEIC': jpeg(1),
    'DCIM/100APPLE/IMG_1234.MOV': mp4(1),
    'DCIM/100APPLE/IMG_E1234.JPG': jpeg(2),
    'DCIM/100APPLE/IMG_1234.AAE': AAE,
  };
  const result = await gate(pick(files, 'DCIM/100APPLE/IMG_E1234.JPG'), [way]);
  assert.equal(result.unfilter.state, 'NO_DETERMINISTIC_OUTCOME');
  const finding = result.unfilter.deciding[0] as Finding;
  assert.match(finding.condition, /an edited copy in an iPhone or iPad photo import \(DCIM folder\), beside "IMG_1234\.HEIC"/);
  assert.match(finding.condition, /Apple does not document that naming/);
  assert.match(finding.requirement ?? '', /Unmodified Originals: "Photos and videos are downloaded in the same file format that was originally captured or imported and do not include any edits\."/);
  assert.ok(finding.evidence.includes(
    'adjustment record: DCIM/100APPLE/IMG_1234.AAE, format com.apple.photo 1.4, editor com.apple.mobileslideshow, base version 0, made 2024-05-01T10:40:00Z; it names no file',
  ));
  assert.ok(finding.evidence.some((line) => line.startsWith('named as the earlier file: DCIM/100APPLE/IMG_1234.MOV, ')));

  // With the record stated, the picture pairs with the picture, not with the motion clip.
  const proven = await gate(pick(files, 'DCIM/100APPLE/IMG_E1234.JPG'), [createWay(stated('apple-device'))]);
  assert.equal(proven.unfilter.state, 'DETERMINISTIC_COMPLIANCE');
  assert.equal(proven.unfilter.deciding[0]?.output?.note, 'the file as it was before the edit, from DCIM/100APPLE/IMG_1234.HEIC');
});

test('Apple device import: a file with only an adjustment record beside it is reported as the earlier file of an edit not in the set', async () => {
  const files: Files = { 'DCIM/100APPLE/IMG_2000.JPG': jpeg(1), 'DCIM/100APPLE/IMG_2000.AAE': AAE };
  const result = await gate(pick(files, 'DCIM/100APPLE/IMG_2000.JPG'), [way]);
  assert.equal(result.unfilter.state, 'NO_DETERMINISTIC_OUTCOME');
  assert.match(
    result.unfilter.deciding[0]?.condition ?? '',
    /an adjustment record is kept beside it \("IMG_2000\.AAE"\) and the edited copy is not among the files chosen/,
  );
});

test('Snapchat Memories: main and layer are described; no table makes either a proven original', async () => {
  const files: Files = {
    'memories/2024-05-01_ab12-main.mp4': mp4(1),
    'memories/2024-05-01_ab12-overlay.png': png(6),
  };
  for (const table of [LAYOUTS, stated('snapchat-memories')]) {
    const main = await gate(pick(files, 'memories/2024-05-01_ab12-main.mp4'), [createWay(table)]);
    assert.equal(main.unfilter.state, 'NO_DETERMINISTIC_OUTCOME');
    assert.equal(main.unAi.state, 'NO_DETERMINISTIC_OUTCOME');
    const finding = main.unfilter.deciding[0] as Finding;
    assert.match(finding.condition, /the media without its layer in a Snapchat Memories export \(My Data\): the layer is kept beside it \("2024-05-01_ab12-overlay\.png"\)/);
    assert.match(finding.condition, /Nothing in the export records whether a lens, a filter or an AI step was applied before the media was saved/);
    assert.ok(finding.evidence.includes(
      'named as the layer: memories/2024-05-01_ab12-overlay.png, 33 bytes, PNG 1080x1920, colour type 6 (alpha channel: yes)',
    ));
    assert.equal(finding.output, undefined);

    const layer = await gate(pick(files, 'memories/2024-05-01_ab12-overlay.png'), [createWay(table)]);
    assert.equal(layer.unfilter.state, 'NO_DETERMINISTIC_OUTCOME');
    assert.match(layer.unfilter.deciding[0]?.condition ?? '', /It was laid over "2024-05-01_ab12-main\.mp4"/);
    assert.equal(layer.unfilter.deciding[0]?.requirement, 'Choose the media this layer was laid over: "memories/2024-05-01_ab12-main.mp4".');
  }
});

test('the same folder gives the same findings every time', async () => {
  const first = await gate(pick(TAKEOUT, EDITED), [way]);
  const second = await gate(pick(TAKEOUT, EDITED), [way]);
  assert.deepEqual(first, second);
});

test('a folder pick is turned into a set: relative paths, ranged reads, and the picked file by its own path', async () => {
  const file = (relative: string, bytes: Uint8Array): PickedFile => ({
    name: relative.slice(relative.lastIndexOf('/') + 1),
    size: bytes.length,
    webkitRelativePath: relative,
    slice: (start = 0, end = bytes.length) => new Blob([bytes.slice(start, end)]),
  });
  const edited = file('Photos from 2024/IMG_0001-edited.jpg', jpeg(2));
  const original = file('Photos from 2024/IMG_0001.jpg', jpeg(1));
  const set = exportSetFor(edited, [edited, original]);
  assert.equal(set.self, 'Photos from 2024/IMG_0001-edited.jpg');
  assert.deepEqual(set.entries.map((e) => e.path), ['Photos from 2024/IMG_0001-edited.jpg', 'Photos from 2024/IMG_0001.jpg']);
  assert.deepEqual(Array.from(await entryFromFile(original).read(2, 3)), [0xff, 0xe0, 0x00]);
  assert.deepEqual(Array.from(await entryFromFile(original).read(12, 100)), [0xff, 0xd9]);

  // Picked one by one there is no relative path: the name alone is the path, and files picked together are one folder.
  const loose = { ...edited, webkitRelativePath: '' };
  assert.equal(exportSetFor(loose, [loose]).self, 'IMG_0001-edited.jpg');

  const input = withExportSet(fromBytes(edited.name, jpeg(2)), set);
  const result = await gate(input, [createWay(stated('google-takeout'))]);
  assert.equal(result.unfilter.state, 'DETERMINISTIC_COMPLIANCE');
  assert.deepEqual(Array.from(result.unfilter.deciding[0]?.output?.bytes ?? []), Array.from(jpeg(1)));
});
