// Way W5: the other containers it reads, the other signature algorithm the test chain can make, chains with a
// certificate between signer and root, and the shipped trust list's own certificates. Vectors as in W5.way.test.ts:
// built here from fixed bytes, signed with keys made inside the test, the test anchor injected.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { gate } from '../src/core/gate.ts';
import { fromBytes } from '../src/core/input.ts';
import type { GateResult, Way } from '../src/core/types.ts';
import { equal } from '../src/ways/W5/bytes.ts';
import { createWay } from '../src/ways/W5/index.ts';
import * as kit from '../src/ways/W5/testkit.ts';
import { C2PA_TRUST_LIST_PEM } from '../src/ways/W5/trustlist.ts';
import { OID, parsePemBundle, signedBy } from '../src/ways/W5/x509.ts';

const DST = 'http://cv.iptc.org/newscodes/digitalsourcetype/';
const pattern = (n: number, a: number, b: number) => Uint8Array.from({ length: n }, (_, i) => (i * a + b) % 251);
const MEDIA = pattern(120, 13, 1);
const SCAN = pattern(96, 7, 3);
const EARLIER = kit.jpeg(undefined, pattern(80, 11, 5)).file;

type Build = (binding: kit.Assertion) => Promise<Uint8Array>;

const wayWith = (p: kit.Pki): Way => createWay({ anchors: [p.anchor], anchorsName: 'test anchor', now: () => kit.NOW });
const probe = (name: string, bytes: Uint8Array, p: kit.Pki): Promise<GateResult> => gate(fromBytes(name, bytes), [wayWith(p)]);

const made = (p: kit.Pki, source: string, extra: Partial<kit.ManifestSpec> = {}): Build => async (binding) =>
  kit.store(await kit.manifest({
    label: 'urn:c2pa:made',
    assertions: [kit.cborAssertion('c2pa.actions.v2', { actions: [{ action: 'c2pa.created', digitalSourceType: DST + source }], allActionsIncluded: true }), binding],
    pki: p,
    ...extra,
  }));

const filtered = (p: kit.Pki): Build => async (binding) => {
  const data = kit.fileAssertion('c2pa.embedded-data', 'image/jpeg', EARLIER);
  const ingredient = kit.cborAssertion('c2pa.ingredient.v3', { relationship: 'parentOf', 'dc:title': 'IMG_0001', 'dc:format': 'image/jpeg', data: await kit.assertionUri(data) });
  const actions = kit.cborAssertion('c2pa.actions.v2', {
    actions: [{ action: 'c2pa.opened', parameters: { ingredients: [await kit.assertionUri(ingredient)] } }, { action: 'c2pa.filtered' }],
    allActionsIncluded: true,
  });
  return kit.store(await kit.manifest({ label: 'urn:c2pa:edited', assertions: [actions, ingredient, data, binding], pki: p }));
};

const flipped = (file: Uint8Array, at: number): Uint8Array => {
  const out = file.slice();
  out[at]! ^= 1;
  return out;
};

function unsettled(r: GateResult, text: RegExp): void {
  for (const v of [r.unfilter, r.unAi]) {
    assert.equal(v.state, 'NO_DETERMINISTIC_OUTCOME');
    assert.match(v.deciding[0]!.condition, text);
    assert.equal(v.deciding[0]!.output, undefined);
  }
}

// ---- containers ----------------------------------------------------------------------------------------------

test('WebP: credentials in a RIFF C2PA chunk; one changed media byte breaks the binding', async () => {
  const p = await kit.pki();
  const file = await kit.signedWebp(made(p, 'digitalCapture'), MEDIA);
  const r = await probe('a.webp', file, p);
  assert.equal(r.container?.format, 'webp');
  assert.equal(r.unfilter.state, 'DETERMINISTIC_COMPLIANCE');
  assert.equal(r.unAi.state, 'DETERMINISTIC_COMPLIANCE');
  unsettled(await probe('a.webp', flipped(file, 30), p), /do not stand as proof/);
  const edited = await probe('a.webp', await kit.signedWebp(filtered(p), MEDIA), p);
  assert.deepEqual(edited.unfilter.deciding[0]!.output?.bytes, EARLIER);
});

test('TIFF: credentials under tag 0xCD41; one changed directory byte breaks the binding', async () => {
  const p = await kit.pki();
  const file = await kit.signedTiff(made(p, 'trainedAlgorithmicMedia'));
  const r = await probe('a.tif', file, p);
  assert.equal(r.container?.format, 'tiff');
  assert.equal(r.unAi.state, 'DETERMINISTIC_VIOLATION');
  assert.equal(r.unfilter.state, 'DETERMINISTIC_COMPLIANCE');
  unsettled(await probe('a.tif', flipped(file, 18), p), /do not stand as proof/);
});

test('HEIF picture and QuickTime video: the same ISO-BMFF rule as MP4', async () => {
  const p = await kit.pki();
  const heic = await kit.signedMp4(filtered(p), MEDIA, 3, [], 'heicmif1heic');
  const picture = await probe('a.heic', heic, p);
  assert.equal(picture.container?.format, 'heif');
  assert.equal(picture.container?.kind, 'picture');
  assert.equal(picture.unfilter.state, 'DETERMINISTIC_COMPLIANCE');
  assert.deepEqual(picture.unfilter.deciding[0]!.output?.bytes, EARLIER);
  const mov = await kit.signedMp4(made(p, 'digitalCapture'), MEDIA, 3, [], 'qt  qt  ');
  const video = await probe('a.mov', mov, p);
  assert.equal(video.container?.format, 'mov');
  assert.equal(video.unAi.state, 'DETERMINISTIC_COMPLIANCE');
  assert.equal(video.unfilter.state, 'DETERMINISTIC_COMPLIANCE');
  assert.equal(video.unfilter.deciding[0]!.output, undefined);
  unsettled(await probe('a.mov', flipped(mov, mov.length - 3), p), /do not stand as proof/);
});

// ---- ECDSA ---------------------------------------------------------------------------------------------------

test('ES256: a P-256 signer under a P-256 root; a broken signature; a signature made with another key', async () => {
  const p = await kit.pki({}, 11, 12, 'ES256');
  const good = await probe('a.jpg', await kit.signedJpeg(made(p, 'digitalCapture'), SCAN), p);
  assert.equal(good.unAi.state, 'DETERMINISTIC_COMPLIANCE');
  assert.ok(good.unAi.deciding[0]!.evidence.some((line) => line.includes('ES256 signature over the claim verifies')));
  // The picture bytes are covered by a hash the signature covers; ECDSA vectors differ per run, the verdicts do not.
  unsettled(await probe('a.jpg', await kit.signedJpeg(made(p, 'digitalCapture', { breakSignature: true }), SCAN), p), /ES256 signature does not verify/);
  const other = await kit.pki({}, 11, 13, 'ES256');
  const forged: kit.Pki = { ...other, signerCert: p.signerCert };
  unsettled(await probe('a.jpg', await kit.signedJpeg(made(forged, 'digitalCapture'), SCAN), p), /ES256 signature does not verify/);
  // A P-256 chain does not validate under an Ed25519 root of the same name.
  const sameName = await kit.pki({}, 11, 12);
  unsettled(await probe('a.jpg', await kit.signedJpeg(made(p, 'digitalCapture'), SCAN), sameName), /is not trusted/);
});

// ---- chains --------------------------------------------------------------------------------------------------

test('a certificate between signer and root: accepted when it is a CA, refused when it is not', async () => {
  const good = await kit.pkiWithMiddle();
  const r = await probe('a.jpg', await kit.signedJpeg(made(good, 'digitalCapture'), SCAN), good);
  assert.equal(r.unAi.state, 'DETERMINISTIC_COMPLIANCE');

  // An end-entity certificate used to issue another: basicConstraints says it is not a CA.
  const leafAsIssuer = await kit.pkiWithMiddle({ ca: false, eku: [OID.c2paClaimSigning] });
  unsettled(await probe('a.jpg', await kit.signedJpeg(made(leafAsIssuer, 'digitalCapture'), SCAN), leafAsIssuer), /is not trusted: no trust anchor issued/);

  // A CA whose key usage does not allow signing certificates.
  const noCertSign = await kit.pkiWithMiddle({ keyUsage: 0x80 });
  unsettled(await probe('a.jpg', await kit.signedJpeg(made(noCertSign, 'digitalCapture'), SCAN), noCertSign), /is not trusted: no trust anchor issued/);

  // A CA outside its validity period on the validation day.
  const expired = await kit.pkiWithMiddle({ notAfter: Date.UTC(2026, 5, 30) });
  unsettled(await probe('a.jpg', await kit.signedJpeg(made(expired, 'digitalCapture'), SCAN), expired), /"Test Middle \(fishifry test\)" is valid 2026-01-01 to 2026-06-30, not on 2026-12-26/);

  // The chain is sent without the middle certificate: nothing links the signer to the root.
  const missing: kit.Pki = { ...good, chain: [] };
  unsettled(await probe('a.jpg', await kit.signedJpeg(made(missing, 'digitalCapture'), SCAN), good), /is not trusted: no trust anchor issued/);
});

test('a trust anchor that is not a CA anchors nothing', async () => {
  const p = await kit.pki();
  const notCa = await kit.certificate({ cn: 'Test Root 1', serial: 1, subject: p.root, issuerCn: 'Test Root 1', issuer: p.root, ca: false, keyUsage: 0x80 });
  const { parseCertificate } = await import('../src/ways/W5/x509.ts');
  const w = createWay({ anchors: [parseCertificate(notCa)], anchorsName: 'test anchor', now: () => kit.NOW });
  const r = await gate(fromBytes('a.jpg', await kit.signedJpeg(made(p, 'digitalCapture'), SCAN)), [w]);
  unsettled(r, /is not trusted/);
});

// ---- the shipped trust list ----------------------------------------------------------------------------------

test('shipped trust list: every self-issued certificate verifies under its own key with W5\'s verifier', async () => {
  const anchors = parsePemBundle(C2PA_TRUST_LIST_PEM);
  const selfIssued = anchors.filter((c) => equal(c.subject, c.issuer));
  assert.ok(selfIssued.length > 0);
  for (const c of selfIssued) assert.equal(await signedBy(c, c), true, c.name);
  // Every certificate on the list is a CA: none of them could itself sign a claim under the C2PA profile.
  assert.ok(anchors.every((c) => c.ca));
});
