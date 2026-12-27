// W1 against a photo library made in the test. Every vector is built from bytes here; nothing is random.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gate } from '../src/core/gate.ts';
import { fromBytes } from '../src/core/input.ts';
import type { Finding, MediaInput, PlatformBridge } from '../src/core/types.ts';
import { CHUNK_BYTES, CODE, MAX_OUTPUT_BYTES, METHOD, libraryInput, pickFromLibrary, way, withNetwork } from '../src/ways/W1/index.ts';
import type { Access, Adjustment, LibraryResource } from '../src/ways/W1/index.ts';

function ascii(s: string): number[] {
  return Array.from(s, (c) => c.charCodeAt(0));
}

/** A deterministic body after a fixed head, so two files of one kind differ and ranges can be checked. */
function file(head: number[], length: number, seed: number): Uint8Array {
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i += 1) out[i] = (i * 31 + seed) % 251;
  out.set(head, 0);
  return out;
}

const JPEG_HEAD = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00];
const HEIC_HEAD = [0, 0, 0, 24, ...ascii('ftypheic'), 0, 0, 0, 0, ...ascii('mif1heic')];
const MOV_HEAD = [0, 0, 0, 20, ...ascii('ftypqt  '), 0, 0, 0, 0, ...ascii('qt  ')];

const ORIGINAL_PHOTO = file(HEIC_HEAD, 2 * CHUNK_BYTES + 12345, 7); // spans three read calls
const EDITED_PHOTO = file(JPEG_HEAD, 4096, 3);
const ORIGINAL_VIDEO = file(MOV_HEAD, CHUNK_BYTES + 1, 11);
const EDITED_VIDEO = file(MOV_HEAD, 9000, 5);

interface Item {
  mediaType: 'image' | 'video' | 'audio';
  hasAdjustments: boolean;
  resources: LibraryResource[];
  data: Record<string, Uint8Array>;
  inCloud?: string[];
  huge?: boolean;
  adjustment?: Adjustment;
}

interface Library {
  bridge: PlatformBridge;
  calls: { method: string; args: Record<string, unknown> }[];
  open: Set<string>;
}

function library(
  platform: 'ios' | 'android',
  items: Record<string, Item>,
  options: { access?: Access; visible?: string[]; fail?: Record<string, Error>; shortRead?: boolean; picked?: Record<string, unknown> } = {},
): Library {
  const access = options.access ?? 'authorized';
  const calls: Library['calls'] = [];
  const open = new Set<string>();
  const tokens = new Map<string, Uint8Array>();
  let next = 0;
  const rejected = (message: string, code: string) => Object.assign(new Error(message), { code });

  const handle = (method: string, args: Record<string, unknown>): unknown => {
    const failure = options.fail?.[method];
    if (failure !== undefined) throw failure;
    const readable = access === 'authorized' || access === 'limited';
    const ref = typeof args.ref === 'string' ? args.ref : '';
    const item = readable && (options.visible === undefined || options.visible.includes(ref)) ? items[ref] : undefined;
    switch (method) {
      case METHOD.describe:
        if (item === undefined) return { access, found: false, mediaType: 'unknown', hasAdjustments: false, resources: [] };
        return { access, found: true, mediaType: item.mediaType, hasAdjustments: item.hasAdjustments, resources: item.resources };
      case METHOD.adjustment:
        if (item?.adjustment === undefined) throw rejected('no adjustment data', CODE.notFound);
        return item.adjustment;
      case METHOD.export: {
        if (item === undefined) throw rejected('no such item', CODE.notFound);
        const type = String(args.type);
        const data = item.data[type];
        if (data === undefined) throw rejected(`no resource ${type}`, CODE.notFound);
        if (item.inCloud?.includes(type) && args.allowNetwork !== true) throw rejected('the resource requires network access', CODE.networkRequired);
        if (item.huge === true || data.length > Number(args.maxBytes)) return { tooLarge: true };
        const token = `t${(next += 1)}`;
        tokens.set(token, data);
        open.add(token);
        return { tooLarge: false, token, size: data.length, mime: '', name: `original-${type}` };
      }
      case METHOD.read: {
        const data = tokens.get(String(args.token));
        if (data === undefined) throw rejected('no such handle', CODE.notFound);
        const offset = Number(args.offset);
        const length = options.shortRead === true ? Math.min(Number(args.length), 10) : Number(args.length);
        const end = options.shortRead === true && offset >= 20 ? offset : Math.min(data.length, offset + length);
        return { data: Buffer.from(data.subarray(offset, end)).toString('base64') };
      }
      case METHOD.release:
        open.delete(String(args.token));
        return {};
      case METHOD.pick: {
        if (options.picked === undefined) return { cancelled: true };
        const token = `t${(next += 1)}`;
        tokens.set(token, EDITED_PHOTO);
        open.add(token);
        return { token, size: EDITED_PHOTO.length, ...options.picked };
      }
      default:
        throw rejected(`"${method}" is not implemented`, 'UNIMPLEMENTED');
    }
  };

  const bridge: PlatformBridge = {
    platform,
    async call<T>(method: string, args: Record<string, unknown> = {}): Promise<T> {
      calls.push({ method, args });
      return handle(method, args) as T;
    },
  };
  return { bridge, calls, open };
}

const EDITED_PHOTO_ITEM: Item = {
  mediaType: 'image',
  hasAdjustments: true,
  resources: [
    { type: 'photo', mime: 'image/heic', name: 'IMG_0001.HEIC' },
    { type: 'fullSizePhoto', mime: 'image/jpeg', name: 'FullSizeRender.jpg' },
    { type: 'adjustmentData', mime: '', name: 'Adjustments.plist' },
  ],
  data: { photo: ORIGINAL_PHOTO, fullSizePhoto: EDITED_PHOTO },
  adjustment: { formatIdentifier: 'com.apple.photo', formatVersion: '1.4' },
};

const EDITED_VIDEO_ITEM: Item = {
  mediaType: 'video',
  hasAdjustments: true,
  resources: [
    { type: 'video', mime: 'video/quicktime', name: 'IMG_0002.MOV' },
    { type: 'fullSizeVideo', mime: 'video/quicktime', name: 'FullSizeRender.mov' },
    { type: 'adjustmentData', mime: '', name: 'Adjustments.plist' },
  ],
  data: { video: ORIGINAL_VIDEO, fullSizeVideo: EDITED_VIDEO },
};

function picked(bytes: Uint8Array, name: string, lib?: Library, ref?: string): MediaInput {
  const input = fromBytes(name, bytes);
  if (lib !== undefined) input.platform = lib.bridge;
  if (ref !== undefined) input.ref = ref;
  return input;
}

function pair(findings: Finding[]): [Finding, Finding] {
  assert.equal(findings.length, 2);
  const [unfilter, unAi] = findings;
  assert.ok(unfilter !== undefined && unAi !== undefined);
  assert.equal(unfilter.operation, 'unfilter');
  assert.equal(unAi.operation, 'un-ai');
  for (const f of findings) assert.equal(f.way, 'W1');
  return [unfilter, unAi];
}

function refused(findings: Finding[], condition: RegExp, requirement: RegExp): [Finding, Finding] {
  const both = pair(findings);
  for (const f of both) {
    assert.equal(f.state, 'NO_DETERMINISTIC_OUTCOME');
    assert.match(f.condition, condition);
    assert.match(f.requirement ?? '', requirement);
    assert.equal(f.output, undefined);
  }
  return both;
}

test('the web build has no library to ask and says what would settle it', async () => {
  refused(await way.probe(picked(EDITED_PHOTO, 'a.jpg')), /running as a web page/, /iPhone or iPad whose Photos library holds it/);
});

test('Android: the platform keeps no pre-edit original, and the device is not asked', async () => {
  const lib = library('android', { x: EDITED_PHOTO_ITEM });
  const [unfilter] = refused(
    await way.probe(picked(EDITED_PHOTO, 'a.jpg', lib, 'content://media/external/images/media/1')),
    /keeps one file per item/,
    /app that made the edit/,
  );
  assert.ok(unfilter.evidence.some((line) => line.includes('ORIGINAL_DOCUMENT_ID')));
  assert.equal(lib.calls.length, 0);
});

test('iOS: a file without a library identifier cannot be looked up', async () => {
  const lib = library('ios', {});
  refused(await way.probe(picked(EDITED_PHOTO, 'a.jpg', lib)), /did not come with a photo library identifier/, /library picker/);
  assert.equal(lib.calls.length, 0);
});

test('iOS: without permission the way names who can give it', async () => {
  const cases: [Access, RegExp][] = [
    ['notDetermined', /when fishifry asks/],
    ['denied', /Settings, Privacy & Security, Photos/],
    ['restricted', /whoever manages the device/],
  ];
  for (const [access, who] of cases) {
    const lib = library('ios', { a: EDITED_PHOTO_ITEM }, { access });
    const [unfilter] = refused(await way.probe(picked(EDITED_PHOTO, 'a.jpg', lib, 'a')), /not allowed to read the library/, who);
    assert.ok(unfilter.evidence.includes(`library access: ${access}`));
    assert.deepEqual(lib.calls.map((c) => c.method), [METHOD.describe]);
  }
});

test('iOS: limited access that does not include the item', async () => {
  const lib = library('ios', { a: EDITED_PHOTO_ITEM }, { access: 'limited', visible: [] });
  refused(await way.probe(picked(EDITED_PHOTO, 'a.jpg', lib, 'a')), /not among them/, /added to the photos fishifry may read/);
});

test('iOS: an item the library never edited is already its original; earlier history is not the library\'s', async () => {
  const item: Item = {
    mediaType: 'image',
    hasAdjustments: false,
    resources: [{ type: 'photo', mime: 'image/jpeg', name: 'IMG_0003.JPG' }],
    data: { photo: EDITED_PHOTO },
  };
  const lib = library('ios', { a: item });
  const [unfilter] = refused(await way.probe(picked(EDITED_PHOTO, 'a.jpg', lib, 'a')), /records no edit for this item/, /before it entered this library/);
  assert.ok(unfilter.evidence.some((line) => line.includes('photo (image/jpeg, IMG_0003.JPG)')));
  assert.deepEqual(lib.calls.map((c) => c.method), [METHOD.describe]);
});

test('iOS: an edited picture comes back as the stored original, byte for byte, for both operations', async () => {
  const lib = library('ios', { a: EDITED_PHOTO_ITEM });
  const [unfilter, unAi] = pair(await way.probe(picked(EDITED_PHOTO, 'IMG_0001.jpg', lib, 'a')));
  for (const f of [unfilter, unAi]) {
    assert.equal(f.state, 'DETERMINISTIC_COMPLIANCE');
    assert.equal(f.requirement, undefined);
    assert.ok(f.output !== undefined);
    assert.deepEqual(f.output.bytes, ORIGINAL_PHOTO);
    assert.equal(f.output.mime, 'image/heic'); // decided by the original's own first bytes
    assert.match(f.output.note, /resource "photo"/);
    assert.match(f.condition, /first captured or imported/);
    assert.ok(f.evidence.includes('most recent edit written by: com.apple.photo, format version 1.4'));
    assert.ok(f.evidence.includes(`returned: resource "photo", ${ORIGINAL_PHOTO.length} bytes, image/heic`));
    assert.ok(f.evidence.includes('the picked file and the original differ'));
    assert.ok(f.evidence.some((line) => line.includes('not what kind it was')));
  }
  assert.match(unfilter.condition, /any filter among those edits/);
  assert.match(unAi.condition, /any AI step among those edits/);

  const exportCall = lib.calls.find((c) => c.method === METHOD.export);
  assert.deepEqual(exportCall?.args, { ref: 'a', type: 'photo', maxBytes: MAX_OUTPUT_BYTES, allowNetwork: false });
  const reads = lib.calls.filter((c) => c.method === METHOD.read);
  assert.deepEqual(
    reads.map((c) => [c.args.offset, c.args.length]),
    [
      [0, CHUNK_BYTES],
      [CHUNK_BYTES, CHUNK_BYTES],
      [2 * CHUNK_BYTES, 12345],
    ],
  );
  assert.equal(lib.open.size, 0, 'the exported copy is released');
});

test('iOS: an edited video comes back as the stored original video', async () => {
  const lib = library('ios', { v: EDITED_VIDEO_ITEM });
  const [unfilter, unAi] = pair(await way.probe(picked(EDITED_VIDEO, 'IMG_0002.mov', lib, 'v')));
  for (const f of [unfilter, unAi]) {
    assert.equal(f.state, 'DETERMINISTIC_COMPLIANCE');
    assert.deepEqual(f.output?.bytes, ORIGINAL_VIDEO);
    assert.equal(f.output?.mime, 'video/quicktime');
    assert.ok(f.evidence.includes('who wrote the most recent edit: not read'));
  }
  assert.equal(lib.calls.find((c) => c.method === METHOD.export)?.args.type, 'video');
});

test('iOS: a Live Photo and a RAW pair are named in the evidence', async () => {
  const item: Item = {
    ...EDITED_PHOTO_ITEM,
    resources: [
      ...EDITED_PHOTO_ITEM.resources,
      { type: 'pairedVideo', mime: 'video/quicktime', name: 'IMG_0001.MOV' },
      { type: 'alternatePhoto', mime: 'image/x-adobe-dng', name: 'IMG_0001.DNG' },
    ],
  };
  const lib = library('ios', { a: item });
  const [unfilter] = pair(await way.probe(picked(EDITED_PHOTO, 'a.jpg', lib, 'a')));
  assert.equal(unfilter.state, 'DETERMINISTIC_COMPLIANCE');
  assert.ok(unfilter.evidence.some((line) => line.includes('resource pairedVideo')));
  assert.ok(unfilter.evidence.some((line) => line.includes('resource alternatePhoto')));
});

test('iOS: when the picked file already is the original, the evidence says so', async () => {
  const lib = library('ios', { a: EDITED_PHOTO_ITEM });
  const [unfilter] = pair(await way.probe(picked(ORIGINAL_PHOTO, 'a.heic', lib, 'a')));
  assert.equal(unfilter.state, 'DETERMINISTIC_COMPLIANCE');
  assert.ok(unfilter.evidence.includes('the picked file and the original are byte-identical'));
});

test('iOS: an original that is only in iCloud is not fetched without the person\'s say-so', async () => {
  const item: Item = { ...EDITED_PHOTO_ITEM, inCloud: ['photo'] };
  const lib = library('ios', { a: item });
  refused(await way.probe(picked(EDITED_PHOTO, 'a.jpg', lib, 'a')), /in iCloud and not on this device/, /Download and Keep Originals/);
  assert.equal(lib.calls.filter((c) => c.method === METHOD.read).length, 0);

  const allowed = library('ios', { a: item });
  const input = picked(EDITED_PHOTO, 'a.jpg', allowed, 'a');
  input.platform = withNetwork(allowed.bridge);
  const [unfilter] = pair(await way.probe(input));
  assert.equal(unfilter.state, 'DETERMINISTIC_COMPLIANCE');
  assert.deepEqual(unfilter.output?.bytes, ORIGINAL_PHOTO);
  assert.equal(allowed.calls.find((c) => c.method === METHOD.export)?.args.allowNetwork, true);
});

test('iOS: an original too large for memory is still compliance, saved by the device instead', async () => {
  const lib = library('ios', { v: { ...EDITED_VIDEO_ITEM, huge: true } });
  const [unfilter, unAi] = pair(await way.probe(picked(EDITED_VIDEO, 'v.mov', lib, 'v')));
  for (const f of [unfilter, unAi]) {
    assert.equal(f.state, 'DETERMINISTIC_COMPLIANCE');
    assert.equal(f.output, undefined);
    assert.match(f.condition, /the device saves it directly/);
    assert.ok(f.evidence.includes(`to save it: ${METHOD.share}`));
  }
  assert.equal(lib.calls.filter((c) => c.method === METHOD.read).length, 0);
});

test('iOS: an edit recorded with no original resource is not guessed at', async () => {
  const item: Item = {
    mediaType: 'image',
    hasAdjustments: true,
    resources: [{ type: 'fullSizePhoto', mime: 'image/jpeg', name: 'FullSizeRender.jpg' }],
    data: { fullSizePhoto: EDITED_PHOTO },
  };
  const lib = library('ios', { a: item });
  refused(await way.probe(picked(EDITED_PHOTO, 'a.jpg', lib, 'a')), /lists no "photo" resource/, /first added/);
  assert.equal(lib.calls.filter((c) => c.method === METHOD.export).length, 0);
});

test('iOS: a copy that comes out short is refused, not returned', async () => {
  const lib = library('ios', { a: EDITED_PHOTO_ITEM }, { shortRead: true });
  refused(await way.probe(picked(EDITED_PHOTO, 'a.jpg', lib, 'a')), /copying it out failed/, /complete copy of the original/);
  assert.equal(lib.open.size, 0, 'the exported copy is released after a failed read');
});

test('iOS: a library that does not answer, and an item that is not a picture or video', async () => {
  const silent = library('ios', {}, { fail: { [METHOD.describe]: Object.assign(new Error('"W1.describe" is not implemented'), { code: 'UNIMPLEMENTED' }) } });
  refused(await way.probe(picked(EDITED_PHOTO, 'a.jpg', silent, 'a')), /could not be asked about this item: "W1.describe" is not implemented/, /library plugin/);

  const broken = library('ios', { a: EDITED_PHOTO_ITEM }, { fail: { [METHOD.export]: new Error('disk full') } });
  refused(await way.probe(picked(EDITED_PHOTO, 'a.jpg', broken, 'a')), /reading it failed: disk full/, /readable on this device/);

  const audio = library('ios', { a: { ...EDITED_PHOTO_ITEM, mediaType: 'audio' } });
  refused(await way.probe(picked(EDITED_PHOTO, 'a.jpg', audio, 'a')), /neither a picture nor a video/, /picture or video item/);
});

test('through the gate: compliance on iOS with the original offered, no outcome on the web', async () => {
  const lib = library('ios', { a: EDITED_PHOTO_ITEM });
  const onDevice = await gate(picked(EDITED_PHOTO, 'IMG_0001.jpg', lib, 'a'), [way]);
  for (const verdict of [onDevice.unfilter, onDevice.unAi]) {
    assert.equal(verdict.state, 'DETERMINISTIC_COMPLIANCE');
    assert.equal(verdict.deciding.length, 1);
    assert.equal(verdict.deciding[0]?.way, 'W1');
    assert.deepEqual(verdict.deciding[0]?.output?.bytes, ORIGINAL_PHOTO);
  }
  const onWeb = await gate(picked(EDITED_PHOTO, 'IMG_0001.jpg'), [way]);
  for (const verdict of [onWeb.unfilter, onWeb.unAi]) {
    assert.equal(verdict.state, 'NO_DETERMINISTIC_OUTCOME');
    assert.equal(verdict.deciding[0]?.way, 'W1');
  }
});

test('the picker hands over the current file in ranges, with the library identifier', async () => {
  const lib = library('ios', { a: EDITED_PHOTO_ITEM }, { picked: { ref: 'a', name: 'IMG_0001.jpg', mime: 'image/jpeg' } });
  const input = await pickFromLibrary(lib.bridge);
  assert.ok(input !== null);
  assert.equal(input.ref, 'a');
  assert.equal(input.name, 'IMG_0001.jpg');
  assert.equal(input.size, EDITED_PHOTO.length);
  assert.deepEqual(await input.read(0, EDITED_PHOTO.length), EDITED_PHOTO);
  assert.deepEqual(await input.read(100, 50), EDITED_PHOTO.subarray(100, 150));
  assert.deepEqual(await input.read(EDITED_PHOTO.length - 5, 500), EDITED_PHOTO.subarray(EDITED_PHOTO.length - 5));
  assert.equal((await input.read(EDITED_PHOTO.length + 10, 4)).length, 0);

  const result = await gate(input, [way]);
  assert.equal(result.unfilter.state, 'DETERMINISTIC_COMPLIANCE');
  assert.deepEqual(result.unfilter.deciding[0]?.output?.bytes, ORIGINAL_PHOTO);

  assert.equal(await pickFromLibrary(library('ios', {}).bridge), null, 'a cancelled pick is null');
  const noRef = libraryInput(lib.bridge, { ref: null, token: 't1', size: 3, name: 'x', mime: '' });
  assert.equal('ref' in noRef, false);
});
