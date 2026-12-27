// Way W5 through the gate. Every vector is built here from fixed bytes with a signing chain made inside the test
// (testkit.ts: Ed25519 keys from fixed seeds). The test trust anchor is injected with createWay; the shipped trust
// list is never changed, and the test chain does not validate against it (see "untrusted signer").

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { gate } from '../src/core/gate.ts';
import { fromBytes } from '../src/core/input.ts';
import type { Finding, GateResult, Way } from '../src/core/types.ts';
import { concat, fromAscii, fromHex } from '../src/ways/W5/bytes.ts';
import { createWay, way } from '../src/ways/W5/index.ts';
import * as kit from '../src/ways/W5/testkit.ts';
import { C2PA_TRUST_LIST_PEM } from '../src/ways/W5/trustlist.ts';
import { OID, parsePemBundle } from '../src/ways/W5/x509.ts';

const DST = 'http://cv.iptc.org/newscodes/digitalsourcetype/';
const pattern = (n: number, a: number, b: number) => Uint8Array.from({ length: n }, (_, i) => (i * a + b) % 251);

const SCAN = pattern(96, 7, 3);
const EARLIER_JPEG = kit.jpeg(undefined, pattern(80, 11, 5)).file;
const EARLIER_PNG = kit.png(undefined);
const MEDIA = pattern(120, 13, 1);
const EARLIER_MP4 = concat([
  kit.box('ftyp', fromAscii('isom'), Uint8Array.of(0, 0, 2, 0), fromAscii('isomiso2mp41')),
  kit.box('moov', kit.box('mvhd', new Uint8Array(100))),
  kit.box('mdat', pattern(90, 17, 2)),
]);
const THUMBNAIL = kit.jpeg(undefined, pattern(12, 3, 1)).file;

type Build = (binding: kit.Assertion) => Promise<Uint8Array>;

const wayWith = (p: kit.Pki, now: number = kit.NOW): Way => createWay({ anchors: [p.anchor], anchorsName: 'test anchor', now: () => now });

const actions = (list: unknown[], all: boolean | 'omitted' = true) =>
  kit.cborAssertion('c2pa.actions.v2', all === 'omitted' ? { actions: list } : { actions: list, allActionsIncluded: all });
const created = (source: string) => ({ action: 'c2pa.created', digitalSourceType: DST + source });
const FILTERED = { action: 'c2pa.filtered' };
const AI_EDIT = { action: 'c2pa.edited', digitalSourceType: DST + 'compositeWithTrainedAlgorithmicMedia' };

/** A file whose record begins with a creation. */
const made = (p: kit.Pki, source: string, extra: Partial<kit.ManifestSpec> = {}, more: unknown[] = [], all: boolean | 'omitted' = true): Build =>
  async (binding) => kit.store(await kit.manifest({ label: 'urn:c2pa:made', assertions: [actions([created(source), ...more], all), binding], pki: p, ...extra }));

interface Edit {
  step: unknown;
  earlier?: Uint8Array;
  mime?: string;
  carry?: 'data' | 'thumbnail' | 'none';
  spec?: Partial<kit.ManifestSpec>;
}

/** The assertions of a record that opens a file and applies one step to it. */
async function editAssertions(e: Edit, more: Record<string, unknown> = {}, suffix = ''): Promise<kit.Assertion[]> {
  const carry = e.carry ?? 'data';
  const mime = e.mime ?? 'image/jpeg';
  const data = kit.fileAssertion(`c2pa.embedded-data${suffix}`, mime, e.earlier ?? EARLIER_JPEG);
  const thumbnail = kit.fileAssertion(`c2pa.thumbnail.ingredient${suffix}`, 'image/jpeg', THUMBNAIL);
  const value: Record<string, unknown> = { relationship: 'parentOf', 'dc:title': 'IMG_0001', 'dc:format': mime, ...more };
  if (carry === 'data') value.data = await kit.assertionUri(data);
  if (carry === 'thumbnail') value.thumbnail = await kit.assertionUri(thumbnail);
  const ingredient = kit.cborAssertion('c2pa.ingredient.v3', value);
  const opened = { action: 'c2pa.opened', parameters: { ingredients: [await kit.assertionUri(ingredient)] } };
  return [actions([opened, e.step]), ingredient, ...(carry === 'data' ? [data] : carry === 'thumbnail' ? [thumbnail] : [])];
}

/** A file whose record opens an earlier file and applies one step to it. */
const edited = (p: kit.Pki, e: Edit): Build => async (binding) =>
  kit.store(await kit.manifest({ label: 'urn:c2pa:edited', assertions: [...(await editAssertions(e)), binding], pki: p, ...(e.spec ?? {}) }));

const probe = (name: string, bytes: Uint8Array, w: Way): Promise<GateResult> => gate(fromBytes(name, bytes), [w]);
const one = (v: { deciding: Finding[] }): Finding => {
  assert.equal(v.deciding.length, 1);
  return v.deciding[0]!;
};

function unsettledBoth(r: GateResult, text: RegExp): void {
  for (const v of [r.unfilter, r.unAi]) {
    assert.equal(v.state, 'NO_DETERMINISTIC_OUTCOME');
    const f = one(v);
    assert.equal(f.way, 'W5');
    assert.match(f.condition, text);
    assert.equal(f.output, undefined);
    assert.ok(f.requirement && f.requirement.length > 0);
  }
}

// ---- COMPLIANCE: the earlier file returned byte for byte ----------------------------------------------------

test('P3 picture, JPEG: a filter recorded over an opened file returns that file byte for byte', async () => {
  const p = await kit.pki();
  const file = await kit.signedJpeg(edited(p, { step: FILTERED }), SCAN);
  const r = await probe('a.jpg', file, wayWith(p));
  assert.equal(r.unfilter.state, 'DETERMINISTIC_COMPLIANCE');
  const f = one(r.unfilter);
  assert.deepEqual(f.output?.bytes, EARLIER_JPEG);
  assert.equal(f.output?.mime, 'image/jpeg');
  assert.match(f.condition, /c2pa\.filtered/);
  assert.ok(f.evidence.some((line) => line.startsWith('hard binding:')));
  assert.ok(f.evidence.some((line) => line.includes('the validation time (a time supplied by the caller)')));
  assert.ok(f.evidence.some((line) => line.startsWith('not checked:')));
  // The same record says nothing about AI either way.
  assert.equal(r.unAi.state, 'NO_DETERMINISTIC_OUTCOME');
  assert.equal(one(r.unAi).output, undefined);
});

test('P3 picture, PNG: the same through a caBX chunk', async () => {
  const p = await kit.pki();
  const file = await kit.signedPng(edited(p, { step: FILTERED, earlier: EARLIER_PNG, mime: 'image/png' }));
  const r = await probe('a.png', file, wayWith(p));
  assert.equal(r.unfilter.state, 'DETERMINISTIC_COMPLIANCE');
  assert.deepEqual(one(r.unfilter).output?.bytes, EARLIER_PNG);
  assert.equal(one(r.unfilter).output?.mime, 'image/png');
});

test('P4 video, MP4: a filter recorded over an opened file returns that file byte for byte', async () => {
  const p = await kit.pki();
  for (const version of [2, 3] as const) {
    const file = await kit.signedMp4(edited(p, { step: FILTERED, earlier: EARLIER_MP4, mime: 'video/mp4' }), MEDIA, version);
    const r = await probe('a.mp4', file, wayWith(p));
    assert.equal(r.container?.kind, 'video');
    assert.equal(r.unfilter.state, 'DETERMINISTIC_COMPLIANCE');
    assert.deepEqual(one(r.unfilter).output?.bytes, EARLIER_MP4);
    assert.equal(one(r.unfilter).output?.mime, 'video/mp4');
    assert.equal(r.unAi.state, 'NO_DETERMINISTIC_OUTCOME');
  }
});

test('P5 picture: an AI step recorded over an opened file returns that file byte for byte', async () => {
  const p = await kit.pki();
  const file = await kit.signedJpeg(edited(p, { step: AI_EDIT }), SCAN);
  const r = await probe('a.jpg', file, wayWith(p));
  assert.equal(r.unAi.state, 'DETERMINISTIC_COMPLIANCE');
  assert.deepEqual(one(r.unAi).output?.bytes, EARLIER_JPEG);
  assert.match(one(r.unAi).condition, /compositeWithTrainedAlgorithmicMedia/);
  assert.equal(r.unfilter.state, 'NO_DETERMINISTIC_OUTCOME');
});

test('P6 video: an AI step recorded over an opened file returns that file byte for byte', async () => {
  const p = await kit.pki();
  const file = await kit.signedMp4(edited(p, { step: AI_EDIT, earlier: EARLIER_MP4, mime: 'video/mp4' }), MEDIA);
  const r = await probe('a.mp4', file, wayWith(p));
  assert.equal(r.unAi.state, 'DETERMINISTIC_COMPLIANCE');
  assert.deepEqual(one(r.unAi).output?.bytes, EARLIER_MP4);
  assert.equal(r.unfilter.state, 'NO_DETERMINISTIC_OUTCOME');
});

test('the returned media type is what the returned bytes are, not what the record calls them', async () => {
  const p = await kit.pki();
  const file = await kit.signedJpeg(edited(p, { step: FILTERED, earlier: EARLIER_PNG, mime: 'image/jpeg' }), SCAN);
  const r = await probe('a.jpg', file, wayWith(p));
  assert.equal(one(r.unfilter).output?.mime, 'image/png');
});

// ---- COMPLIANCE: the file is its own original ----------------------------------------------------------------

test('P3 and P5 picture: a capture whose record lists every action and no step is its own original', async () => {
  const p = await kit.pki();
  for (const file of [await kit.signedJpeg(made(p, 'digitalCapture'), SCAN), await kit.signedPng(made(p, 'digitalCapture'))]) {
    const r = await probe('a', file, wayWith(p));
    for (const v of [r.unfilter, r.unAi]) {
      assert.equal(v.state, 'DETERMINISTIC_COMPLIANCE');
      const f = one(v);
      assert.equal(f.output, undefined);
      assert.match(f.condition, /its own original/);
    }
  }
});

test('P4 and P6 video: a capture whose record lists every action and no step is its own original', async () => {
  const p = await kit.pki();
  const r = await probe('a.mp4', await kit.signedMp4(made(p, 'digitalCapture'), MEDIA), wayWith(p));
  for (const v of [r.unfilter, r.unAi]) {
    assert.equal(v.state, 'DETERMINISTIC_COMPLIANCE');
    assert.equal(one(v).output, undefined);
  }
});

test('neutral actions after a capture keep the answer; an action of unknown nature does not', async () => {
  const p = await kit.pki();
  const cropped = await probe('a.jpg', await kit.signedJpeg(made(p, 'digitalCapture', {}, [{ action: 'c2pa.cropped' }]), SCAN), wayWith(p));
  assert.equal(cropped.unfilter.state, 'DETERMINISTIC_COMPLIANCE');
  assert.equal(cropped.unAi.state, 'DETERMINISTIC_COMPLIANCE');
  const unknown = await probe('a.jpg', await kit.signedJpeg(made(p, 'digitalCapture', {}, [{ action: 'c2pa.unknown' }]), SCAN), wayWith(p));
  unsettledBoth(unknown, /c2pa\.unknown/);
});

// ---- VIOLATION -----------------------------------------------------------------------------------------------

test('P5 picture and P6 video: created by generative AI from nothing is a violation for un-AI', async () => {
  const p = await kit.pki();
  const files: [string, Uint8Array][] = [
    ['a.jpg', await kit.signedJpeg(made(p, 'trainedAlgorithmicMedia'), SCAN)],
    ['a.mp4', await kit.signedMp4(made(p, 'trainedAlgorithmicMedia'), MEDIA)],
  ];
  for (const [name, file] of files) {
    const r = await probe(name, file, wayWith(p));
    assert.equal(r.unAi.state, 'DETERMINISTIC_VIOLATION');
    const f = one(r.unAi);
    assert.equal(f.output, undefined);
    assert.match(f.condition, /trainedAlgorithmicMedia/);
    // No filter is recorded and every action is listed: for unfilter the file is its own original.
    assert.equal(r.unfilter.state, 'DETERMINISTIC_COMPLIANCE');
    assert.equal(one(r.unfilter).output, undefined);
  }
});

test('created by generative AI from listed inputs is not a violation', async () => {
  const p = await kit.pki();
  const input = kit.cborAssertion('c2pa.ingredient.v3', { relationship: 'inputTo', 'dc:title': 'reference', 'dc:format': 'image/jpeg' });
  const build: Build = async (binding) =>
    kit.store(await kit.manifest({ label: 'urn:c2pa:made', assertions: [actions([created('trainedAlgorithmicMedia')]), input, binding], pki: p }));
  const r = await probe('a.jpg', await kit.signedJpeg(build, SCAN), wayWith(p));
  assert.equal(r.unAi.state, 'NO_DETERMINISTIC_OUTCOME');
  assert.match(one(r.unAi).condition, /1 listed input/);
});

// ---- NO_DETERMINISTIC_OUTCOME: nothing signed ----------------------------------------------------------------

test('no content credentials: unsettled for pictures and videos', async () => {
  const p = await kit.pki();
  unsettledBoth(await probe('a.jpg', kit.jpeg(undefined, SCAN).file, wayWith(p)), /carries no content credentials/);
  unsettledBoth(await probe('a.png', EARLIER_PNG, wayWith(p)), /carries no content credentials/);
  unsettledBoth(await probe('a.mp4', EARLIER_MP4, wayWith(p)), /carries no content credentials/);
});

test('declared but unsigned: an XMP digital source type is named and proves nothing', async () => {
  const p = await kit.pki();
  for (const source of ['trainedAlgorithmicMedia', 'digitalCapture']) {
    const r = await probe('a.jpg', kit.jpeg(undefined, SCAN, kit.xmpApp1(source)).file, wayWith(p));
    unsettledBoth(r, /not signed/);
    assert.ok(one(r.unAi).evidence.some((line) => line.includes(`declared in XMP, unsigned`) && line.endsWith(source)));
  }
});

test('a container W5 has no rule for: unsettled, said to be a limit of W5', async () => {
  const p = await kit.pki();
  const gif = concat([fromAscii('GIF89a'), new Uint8Array(32)]);
  unsettledBoth(await probe('a.gif', gif, wayWith(p)), /no rule for finding content credentials in a gif file/);
});

test('W5 itself never answers INVALID_INPUT: the gate does, before any way is probed', async () => {
  const p = await kit.pki();
  const text = fromAscii('not a picture, not a video');
  const r = await probe('a.txt', text, wayWith(p));
  assert.equal(r.unfilter.state, 'INVALID_INPUT');
  assert.deepEqual(r.probed, []);
  const direct = await wayWith(p).probe(fromBytes('a.txt', text));
  assert.deepEqual(direct.map((f) => f.state), ['NO_DETERMINISTIC_OUTCOME', 'NO_DETERMINISTIC_OUTCOME']);
});

// ---- NO_DETERMINISTIC_OUTCOME: signed, but short of proof ---------------------------------------------------

test('a step is proven but only a thumbnail of the opened file is carried: nothing is returned', async () => {
  const p = await kit.pki();
  const r = await probe('a.jpg', await kit.signedJpeg(edited(p, { step: FILTERED, carry: 'thumbnail' }), SCAN), wayWith(p));
  assert.equal(r.unfilter.state, 'NO_DETERMINISTIC_OUTCOME');
  const f = one(r.unfilter);
  assert.match(f.condition, /only a thumbnail/);
  assert.equal(f.output, undefined);
  assert.match(f.requirement ?? '', /IMG_0001/);
});

test('a step is proven but the opened file is not carried at all', async () => {
  const p = await kit.pki();
  const r = await probe('a.mp4', await kit.signedMp4(edited(p, { step: AI_EDIT, carry: 'none', mime: 'video/mp4' }), MEDIA), wayWith(p));
  assert.equal(r.unAi.state, 'NO_DETERMINISTIC_OUTCOME');
  assert.match(one(r.unAi).condition, /does not carry that file/);
});

test('carried data that is not a picture or video is not returned', async () => {
  const p = await kit.pki();
  const r = await probe('a.jpg', await kit.signedJpeg(edited(p, { step: FILTERED, earlier: fromAscii('some text, not media') }), SCAN), wayWith(p));
  assert.equal(r.unfilter.state, 'NO_DETERMINISTIC_OUTCOME');
  assert.match(one(r.unfilter).condition, /not a readable picture or video/);
});

test('a record that does not state it lists every action proves no absence', async () => {
  const p = await kit.pki();
  for (const all of ['omitted', false] as const) {
    const r = await probe('a.jpg', await kit.signedJpeg(made(p, 'digitalCapture', {}, [], all), SCAN), wayWith(p));
    unsettledBoth(r, /allActionsIncluded is not true/);
  }
});

test('a computational capture is not proof of no AI; it is proof of no filter', async () => {
  const p = await kit.pki();
  const r = await probe('a.jpg', await kit.signedJpeg(made(p, 'computationalCapture'), SCAN), wayWith(p));
  assert.equal(r.unAi.state, 'NO_DETERMINISTIC_OUTCOME');
  assert.match(one(r.unAi).condition, /computational capture/);
  assert.equal(r.unfilter.state, 'DETERMINISTIC_COMPLIANCE');
});

test('a record that opens a file with no history of its own does not prove the absence of a step', async () => {
  const p = await kit.pki();
  const r = await probe('a.jpg', await kit.signedJpeg(edited(p, { step: { action: 'c2pa.cropped' } }), SCAN), wayWith(p));
  unsettledBoth(r, /opens an existing file/);
});

// ---- content credentials that fail a step --------------------------------------------------------------------

test('tampered bytes: one changed byte of the picture breaks the hard binding', async () => {
  const p = await kit.pki();
  const file = await kit.signedJpeg(edited(p, { step: FILTERED }), SCAN);
  const changed = file.slice();
  changed[changed.length - 10]! ^= 1;
  unsettledBoth(await probe('a.jpg', changed, wayWith(p)), /do not stand as proof/);
  const video = await kit.signedMp4(made(p, 'trainedAlgorithmicMedia'), MEDIA);
  const changedVideo = video.slice();
  changedVideo[changedVideo.length - 10]! ^= 1;
  unsettledBoth(await probe('a.mp4', changedVideo, wayWith(p)), /do not stand as proof/);
  const first = video.slice();
  first[9]! ^= 1; // inside ftyp: the brand changes from isom to another the gate still reads as video, or not at all
  const r = await probe('a.mp4', first, wayWith(p));
  assert.notEqual(r.unAi.state, 'DETERMINISTIC_VIOLATION');
  assert.notEqual(r.unAi.state, 'DETERMINISTIC_COMPLIANCE');
});

test('tampered record: an assertion changed after signing', async () => {
  const p = await kit.pki();
  const flip = (wanted: string) => (label: string, bytes: Uint8Array) => {
    if (label !== wanted) return bytes;
    const out = bytes.slice();
    out[out.length - 1]! ^= 1;
    return out;
  };
  for (const label of ['c2pa.actions.v2', 'c2pa.embedded-data', 'c2pa.ingredient.v3']) {
    const file = await kit.signedJpeg(edited(p, { step: FILTERED, spec: { tamper: flip(label) } }), SCAN);
    unsettledBoth(await probe('a.jpg', file, wayWith(p)), /changed after signing|could not be read|not well-formed/);
  }
});

test('an assertion the claim does not list', async () => {
  const p = await kit.pki();
  const extra = kit.cborAssertion('c2pa.actions.v2__1', { actions: [FILTERED] });
  const file = await kit.signedJpeg(made(p, 'digitalCapture', { unlisted: [extra] }), SCAN);
  unsettledBoth(await probe('a.jpg', file, wayWith(p)), /not listed by the signed claim/);
});

test('broken signature', async () => {
  const p = await kit.pki();
  const file = await kit.signedJpeg(made(p, 'digitalCapture', { breakSignature: true }), SCAN);
  unsettledBoth(await probe('a.jpg', file, wayWith(p)), /signature does not verify over the claim/);
});

test('untrusted signer: the test chain does not validate against the shipped trust list, nor against another root', async () => {
  const p = await kit.pki();
  const file = await kit.signedJpeg(made(p, 'trainedAlgorithmicMedia'), SCAN);
  const shipped = createWay({ now: () => kit.NOW });
  unsettledBoth(await probe('a.jpg', file, shipped), /is not trusted: no trust anchor issued/);
  unsettledBoth(await probe('a.jpg', file, way), /is not trusted/);
  const other = await kit.pki({}, 3, 4);
  unsettledBoth(await probe('a.jpg', file, wayWith(other)), /is not trusted: no trust anchor issued/);
  // A signer that presents its own root as the chain is not trusted either.
  const selfMade = await kit.pki({}, 5, 6);
  unsettledBoth(await probe('a.jpg', await kit.signedJpeg(made(selfMade, 'digitalCapture'), SCAN), wayWith(p)), /is not trusted/);
});

test('expired credential, and one not yet valid: judged at the validation time, which the finding names', async () => {
  const p = await kit.pki();
  const file = await kit.signedJpeg(made(p, 'digitalCapture'), SCAN);
  assert.equal((await probe('a.jpg', file, wayWith(p))).unAi.state, 'DETERMINISTIC_COMPLIANCE');
  unsettledBoth(await probe('a.jpg', file, wayWith(p, kit.VALID_TO + 86_400_000)), /is valid 2026-01-01 to 2027-12-31, not on 2028-01-01/);
  unsettledBoth(await probe('a.jpg', file, wayWith(p, kit.VALID_FROM - 86_400_000)), /not on 2025-12-31/);
  const expired = await kit.pki({ notAfter: Date.UTC(2026, 5, 30) });
  unsettledBoth(await probe('a.jpg', await kit.signedJpeg(made(expired, 'digitalCapture'), SCAN), wayWith(expired)), /not on 2026-12-26/);
});

test('a signing certificate off the C2PA profile', async () => {
  const cases: [Partial<kit.CertSpec>, RegExp][] = [
    [{ eku: [] }, /no extended key usage/],
    [{ eku: [OID.timeStamping] }, /time-stamping or OCSP certificate/],
    [{ eku: ['1.3.6.1.5.5.7.3.4'] }, /lacks the C2PA claim-signing purpose/],
    [{ eku: [OID.c2paClaimSigning, OID.anyExtKeyUsage] }, /anyExtendedKeyUsage/],
    [{ ca: true, keyUsage: 0x80 }, /asserts cA/],
    [{ keyUsage: 0x84 }, /asserts keyCertSign/],
  ];
  for (const [overrides, text] of cases) {
    const p = await kit.pki(overrides);
    unsettledBoth(await probe('a.jpg', await kit.signedJpeg(made(p, 'digitalCapture'), SCAN), wayWith(p)), text);
  }
});

test('COSE structure: untagged and both-bucket credentials are rejected; one chain under both labels is accepted', async () => {
  const p = await kit.pki();
  unsettledBoth(await probe('a.jpg', await kit.signedJpeg(made(p, 'digitalCapture', { cose: 'untagged' }), SCAN), wayWith(p)), /COSE_Sign1_Tagged/);
  unsettledBoth(await probe('a.jpg', await kit.signedJpeg(made(p, 'digitalCapture', { cose: 'both-buckets' }), SCAN), wayWith(p)), /both the protected and the unprotected header/);
  const r = await probe('a.jpg', await kit.signedJpeg(made(p, 'digitalCapture', { cose: 'text-label-too' }), SCAN), wayWith(p));
  assert.equal(r.unAi.state, 'DETERMINISTIC_COMPLIANCE');
});

test('a data hash that leaves out bytes outside the content credentials is not a binding', async () => {
  const p = await kit.pki();
  const file = await kit.signedJpeg(made(p, 'digitalCapture'), SCAN, new Uint8Array(0), 40);
  unsettledBoth(await probe('a.jpg', file, wayWith(p)), /lie outside the embedded content credentials/);
});

test('a BMFF hash that leaves out the media, or does not leave out the credentials box, is not a binding', async () => {
  const p = await kit.pki();
  const file = await kit.signedMp4(made(p, 'digitalCapture'), MEDIA, 3, [{ xpath: '/mdat' }]);
  unsettledBoth(await probe('a.mp4', file, wayWith(p)), /leaves out "\/mdat"/);
  const ftyp = await kit.signedMp4(made(p, 'digitalCapture'), MEDIA, 3, [{ xpath: '/ftyp' }]);
  unsettledBoth(await probe('a.mp4', ftyp, wayWith(p)), /leaves out "\/ftyp"/);
});

test('a record without a hard binding, or with a kind W5 does not validate', async () => {
  const p = await kit.pki();
  const none: Build = async () => kit.store(await kit.manifest({ label: 'urn:c2pa:made', assertions: [actions([created('digitalCapture')])], pki: p }));
  unsettledBoth(await probe('a.jpg', kit.jpeg(await none(undefined as never), SCAN).file, wayWith(p)), /no hard binding/);
  const boxes: Build = async () => kit.store(await kit.manifest({
    label: 'urn:c2pa:made',
    assertions: [actions([created('digitalCapture')]), kit.cborAssertion('c2pa.hash.boxes', { boxes: [], alg: 'sha256' })],
    pki: p,
  }));
  unsettledBoth(await probe('a.jpg', kit.jpeg(await boxes(undefined as never), SCAN).file, wayWith(p)), /a kind W5 does not validate/);
});

test('record structure: a creation out of place, two openers, none, an opener that names no parent', async () => {
  const p = await kit.pki();
  const withActions = (list: unknown[]): Build => async (binding) =>
    kit.store(await kit.manifest({ label: 'urn:c2pa:made', assertions: [actions(list), binding], pki: p }));
  unsettledBoth(await probe('a.jpg', await kit.signedJpeg(withActions([{ action: 'c2pa.cropped' }, created('digitalCapture')]), SCAN), wayWith(p)), /somewhere other than the first place/);
  unsettledBoth(await probe('a.jpg', await kit.signedJpeg(withActions([{ action: 'c2pa.cropped' }]), SCAN), wayWith(p)), /begins with neither c2pa\.created nor c2pa\.opened/);
  unsettledBoth(await probe('a.jpg', await kit.signedJpeg(withActions([{ action: 'c2pa.opened' }, FILTERED]), SCAN), wayWith(p)), /does not name exactly one ingredient/);
  const noActions: Build = async (binding) => kit.store(await kit.manifest({ label: 'urn:c2pa:made', assertions: [binding], pki: p }));
  unsettledBoth(await probe('a.jpg', await kit.signedJpeg(noActions, SCAN), wayWith(p)), /no actions assertion/);
});

test('more than one manifest store in a file: all invalid', async () => {
  const p = await kit.pki();
  const storeBytes = await made(p, 'trainedAlgorithmicMedia')(kit.cborAssertion('c2pa.hash.data', { exclusions: [], alg: 'sha256', hash: new Uint8Array(32) }));
  const file = concat([
    fromHex('ffd8'), fromHex('ffe000104a46494600010100000100010000'),
    kit.app11(storeBytes, 60000, 0x0211), kit.app11(storeBytes, 60000, 0x0212),
    fromHex('ffda0008010100003f00'), SCAN, fromHex('ffd9'),
  ]);
  unsettledBoth(await probe('a.jpg', file, wayWith(p)), /2 embedded manifest stores/);
});

// ---- ancestors -----------------------------------------------------------------------------------------------

test('history across two records: each operation gets the file from before its own step', async () => {
  const p = await kit.pki();
  const dummy = kit.cborAssertion('c2pa.hash.data', { exclusions: [], alg: 'sha256', hash: new Uint8Array(32), name: 'earlier file' });
  // The older record: opened the capture, applied an AI step, carries the capture.
  const older = await kit.manifest({ label: 'urn:c2pa:older', assertions: [...(await editAssertions({ step: AI_EDIT, earlier: EARLIER_JPEG })), dummy], pki: p });
  const afterAi = kit.jpeg(undefined, pattern(70, 19, 4)).file;
  const build: Build = async (binding) => {
    const more = {
      activeManifest: await kit.hashedUri('self#jumbf=/c2pa/urn:c2pa:older', older),
      validationResults: { activeManifest: { success: [], informational: [], failure: [] } },
    };
    const newer = await kit.manifest({ label: 'urn:c2pa:newer', assertions: [...(await editAssertions({ step: FILTERED, earlier: afterAi }, more)), binding], pki: p });
    return kit.store(older, newer);
  };
  const r = await probe('a.jpg', await kit.signedJpeg(build, SCAN), wayWith(p));
  assert.equal(r.unfilter.state, 'DETERMINISTIC_COMPLIANCE');
  assert.deepEqual(one(r.unfilter).output?.bytes, afterAi);
  assert.equal(r.unAi.state, 'DETERMINISTIC_COMPLIANCE');
  assert.deepEqual(one(r.unAi).output?.bytes, EARLIER_JPEG);
  assert.ok(one(r.unAi).evidence.some((line) => line.startsWith('ancestor 1:')));
});

test('an ancestor record that fails a step does not count as history', async () => {
  const p = await kit.pki();
  const stranger = await kit.pki({}, 7, 8);
  const dummy = kit.cborAssertion('c2pa.hash.data', { exclusions: [], alg: 'sha256', hash: new Uint8Array(32), name: 'earlier file' });
  const older = await kit.manifest({ label: 'urn:c2pa:older', assertions: [actions([created('digitalCapture')]), dummy], pki: stranger });
  const build: Build = async (binding) => {
    const more = {
      activeManifest: await kit.hashedUri('self#jumbf=/c2pa/urn:c2pa:older', older),
      validationResults: { activeManifest: { success: [], informational: [], failure: [] } },
    };
    const newer = await kit.manifest({ label: 'urn:c2pa:newer', assertions: [...(await editAssertions({ step: { action: 'c2pa.cropped' } }, more)), binding], pki: p });
    return kit.store(older, newer);
  };
  unsettledBoth(await probe('a.jpg', await kit.signedJpeg(build, SCAN), wayWith(p)), /earlier history is not proven/);
});

// ---- determinism, the shipped trust list ---------------------------------------------------------------------

test('determinism: the same bytes give the same findings, and building the vector twice gives the same bytes', async () => {
  const p = await kit.pki();
  const builds: [string, () => Promise<Uint8Array>][] = [
    ['a.jpg', () => kit.signedJpeg(edited(p, { step: FILTERED }), SCAN)],
    ['a.mp4', () => kit.signedMp4(made(p, 'trainedAlgorithmicMedia'), MEDIA)],
    ['a.png', () => kit.signedPng(made(p, 'digitalCapture'))],
  ];
  for (const [name, build] of builds) {
    const file = await build();
    assert.deepEqual(await build(), file);
    const first = await probe(name, file, wayWith(p));
    const second = await probe(name, file.slice(), wayWith(p));
    assert.deepEqual(second, first);
  }
});

test('no finding carries an output unless its state is COMPLIANCE, and an output is never the input', async () => {
  const p = await kit.pki();
  const files = [
    await kit.signedJpeg(edited(p, { step: FILTERED }), SCAN),
    await kit.signedJpeg(edited(p, { step: FILTERED, carry: 'thumbnail' }), SCAN),
    await kit.signedJpeg(made(p, 'trainedAlgorithmicMedia'), SCAN),
    await kit.signedJpeg(made(p, 'digitalCapture'), SCAN),
  ];
  for (const file of files) {
    for (const f of await wayWith(p).probe(fromBytes('a.jpg', file))) {
      if (f.output) {
        assert.equal(f.state, 'DETERMINISTIC_COMPLIANCE');
        assert.notDeepEqual(f.output.bytes, file);
        assert.deepEqual(f.output.bytes, EARLIER_JPEG);
      }
      assert.equal(f.deviceOutput, undefined);
    }
  }
});

test('the shipped trust list parses whole and holds no test certificate', async () => {
  const anchors = parsePemBundle(C2PA_TRUST_LIST_PEM);
  assert.equal(anchors.length, 38);
  assert.ok(anchors.every((c) => !c.name.includes('fishifry')));
  assert.equal(way.id, 'W5');
});
