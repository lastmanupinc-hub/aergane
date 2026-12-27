// Builds signed C2PA test vectors from fixed bytes: keys from fixed seeds (Ed25519 signs deterministically),
// fixed dates, no randomness. Imported only by the W5 tests; nothing in the app imports it.

import * as asn1 from './asn1.ts';
import { concat, fromAscii, fromHex, plain, toUtf8, u64be } from './bytes.ts';
import { Tagged, encode } from './cbor.ts';
import type { Cbor } from './cbor.ts';
import { toBeSigned } from './cose.ts';
import { UUID } from './jumbf.ts';
import { C2PA_BMFF_UUID } from './locate.ts';
import { OID, parseCertificate } from './x509.ts';
import type { Certificate } from './x509.ts';

export const sha256 = async (b: Uint8Array) => new Uint8Array(await crypto.subtle.digest('SHA-256', plain(b)));

/** Plain objects to CBOR maps, recursively, so vectors read like the specification's examples. */
export function m(v: unknown): Cbor {
  if (v instanceof Uint8Array || v instanceof Tagged || v instanceof Map) return v;
  if (Array.isArray(v)) return v.map(m);
  if (v !== null && typeof v === 'object') return new Map(Object.entries(v).map(([k, x]) => [k, m(x)] as [Cbor, Cbor]));
  return v as Cbor;
}

// ---- keys and certificates -----------------------------------------------------------------------------

export type KeyAlg = 'EdDSA' | 'ES256';
export interface Key { privateKey: CryptoKey; spki: Uint8Array; alg: KeyAlg }

const unBase64Url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** An Ed25519 key pair from a 32-byte seed. */
export async function ed25519(seed: Uint8Array): Promise<Key> {
  const pkcs8 = concat([fromHex('302e020100300506032b657004220420'), seed]);
  const extractable = await crypto.subtle.importKey('pkcs8', plain(pkcs8), { name: 'Ed25519' }, true, ['sign']);
  const jwk = await crypto.subtle.exportKey('jwk', extractable);
  return { privateKey: extractable, alg: 'EdDSA', spki: concat([fromHex('302a300506032b6570032100'), unBase64Url(jwk.x!)]) };
}

/**
 * A P-256 key pair from a 32-byte scalar. WebCrypto's ECDSA draws a fresh nonce for every signature, so the bytes of
 * a vector signed with it differ from run to run; what W5 answers for it does not.
 */
export async function p256(scalar: Uint8Array): Promise<Key> {
  const pkcs8 = concat([fromHex('3041020100301306072a8648ce3d020106082a8648ce3d030107042730250201010420'), scalar]);
  const extractable = await crypto.subtle.importKey('pkcs8', plain(pkcs8), { name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
  const jwk = await crypto.subtle.exportKey('jwk', extractable);
  const point = concat([Uint8Array.of(4), unBase64Url(jwk.x!), unBase64Url(jwk.y!)]);
  return { privateKey: extractable, alg: 'ES256', spki: asn1.seq(asn1.seq(asn1.oidDer(OID.ecPublicKey), asn1.oidDer(OID.p256)), asn1.bitString(point)) };
}

/** The signature in the form COSE carries it: 64 bytes for Ed25519, r || s for ECDSA. */
async function signRaw(key: Key, data: Uint8Array): Promise<Uint8Array> {
  const algorithm = key.alg === 'ES256' ? { name: 'ECDSA', hash: 'SHA-256' } : { name: 'Ed25519' };
  return new Uint8Array(await crypto.subtle.sign(algorithm, key.privateKey, plain(data)));
}

export const seed = (n: number) => new Uint8Array(32).fill(n);

function name(cn: string, org: string): Uint8Array {
  const rdn = (oid: string, value: string) => asn1.set(asn1.seq(asn1.oidDer(oid), asn1.utf8String(value)));
  return asn1.seq(rdn(OID.organization, org), rdn(OID.commonName, cn));
}

export interface CertSpec {
  cn: string;
  org?: string;
  serial: number;
  subject: Key;
  issuerCn: string;
  issuerOrg?: string;
  issuer: Key;
  ca?: boolean;
  /** Extended key usages; omit for none. */
  eku?: string[];
  /** Key usage byte: 0x80 digitalSignature, 0x04 keyCertSign. */
  keyUsage?: number;
  notBefore?: number;
  notAfter?: number;
}

export const VALID_FROM = Date.UTC(2026, 0, 1);
export const VALID_TO = Date.UTC(2027, 11, 31);
/** The fixed validation time of the tests. */
export const NOW = Date.UTC(2026, 11, 26, 12);

/** An X.509 v3 certificate signed with the issuer's Ed25519 key. */
export async function certificate(spec: CertSpec): Promise<Uint8Array> {
  const algorithm = asn1.seq(asn1.oidDer(spec.issuer.alg === 'ES256' ? OID.ecdsaSha256 : OID.ed25519));
  const ext = (oid: string, critical: boolean, value: Uint8Array) =>
    asn1.seq(asn1.oidDer(oid), ...(critical ? [asn1.bool(true)] : []), asn1.octets(value));
  const extensions: Uint8Array[] = [];
  extensions.push(ext(OID.basicConstraints, true, spec.ca ? asn1.seq(asn1.bool(true)) : asn1.seq()));
  const usage = spec.keyUsage ?? (spec.ca ? 0x04 : 0x80);
  if (usage !== 0) extensions.push(ext(OID.keyUsage, true, asn1.der(0x03, Uint8Array.of(usage & 0x04 ? 2 : 7, usage))));
  if (spec.eku && spec.eku.length > 0) extensions.push(ext(OID.extKeyUsage, false, asn1.seq(...spec.eku.map((o) => asn1.oidDer(o)))));
  const tbs = asn1.seq(
    asn1.explicit(0, asn1.integer(2)),
    asn1.integer(spec.serial),
    algorithm,
    name(spec.issuerCn, spec.issuerOrg ?? 'fishifry test'),
    asn1.seq(asn1.generalizedTime(spec.notBefore ?? VALID_FROM), asn1.generalizedTime(spec.notAfter ?? VALID_TO)),
    name(spec.cn, spec.org ?? 'fishifry test'),
    spec.subject.spki,
    asn1.explicit(3, asn1.seq(...extensions)),
  );
  let signature = await signRaw(spec.issuer, tbs);
  if (spec.issuer.alg === 'ES256') {
    // X.509 carries an ECDSA signature as SEQUENCE { r INTEGER, s INTEGER }, each in its shortest form.
    const shortest = (v: Uint8Array) => { let i = 0; while (i < v.length - 1 && v[i] === 0) i++; return v.subarray(i); };
    signature = asn1.seq(asn1.integer(shortest(signature.subarray(0, 32))), asn1.integer(shortest(signature.subarray(32))));
  }
  return asn1.seq(tbs, algorithm, asn1.bitString(signature));
}

export interface Pki {
  root: Key;
  rootCert: Uint8Array;
  anchor: Certificate;
  signer: Key;
  signerCert: Uint8Array;
  /** Certificates between the signer and the root, nearest the signer first; they follow the signer in x5chain. */
  chain?: Uint8Array[];
}

/** A root CA and one claim-signing certificate under it. `overrides` changes the signing certificate. */
export async function pki(overrides: Partial<CertSpec> = {}, rootSeed = 1, signerSeed = 2, alg: KeyAlg = 'EdDSA'): Promise<Pki> {
  const make = alg === 'ES256' ? p256 : ed25519;
  const root = await make(seed(rootSeed));
  const signer = await make(seed(signerSeed));
  const rootCert = await certificate({ cn: `Test Root ${rootSeed}`, serial: 1, subject: root, issuerCn: `Test Root ${rootSeed}`, issuer: root, ca: true });
  const signerCert = await certificate({
    cn: 'Test Camera', serial: 2, subject: signer, issuerCn: `Test Root ${rootSeed}`, issuer: root,
    eku: [OID.c2paClaimSigning], ...overrides,
  });
  return { root, rootCert, anchor: parseCertificate(rootCert), signer, signerCert };
}

/** A root, one certificate under it (a CA unless `middle` says otherwise), and a claim-signing certificate under that. */
export async function pkiWithMiddle(middle: Partial<CertSpec> = {}, rootSeed = 1, middleSeed = 9, signerSeed = 2): Promise<Pki> {
  const root = await ed25519(seed(rootSeed));
  const mid = await ed25519(seed(middleSeed));
  const signer = await ed25519(seed(signerSeed));
  const rootCert = await certificate({ cn: `Test Root ${rootSeed}`, serial: 1, subject: root, issuerCn: `Test Root ${rootSeed}`, issuer: root, ca: true });
  const midCert = await certificate({ cn: 'Test Middle', serial: 3, subject: mid, issuerCn: `Test Root ${rootSeed}`, issuer: root, ca: true, ...middle });
  const signerCert = await certificate({ cn: 'Test Camera', serial: 2, subject: signer, issuerCn: 'Test Middle', issuer: mid, eku: [OID.c2paClaimSigning] });
  return { root, rootCert, anchor: parseCertificate(rootCert), signer, signerCert, chain: [midCert] };
}

// ---- JUMBF --------------------------------------------------------------------------------------------

export function box(type: string, ...payload: Uint8Array[]): Uint8Array {
  const body = concat(payload);
  const out = new Uint8Array(8 + body.length);
  new DataView(out.buffer).setUint32(0, out.length);
  out.set(fromAscii(type), 4);
  out.set(body, 8);
  return out;
}

export function superbox(typeUuid: string, label: string, ...boxes: Uint8Array[]): Uint8Array {
  return box('jumb', box('jumd', fromHex(typeUuid), Uint8Array.of(0x03), toUtf8(label), Uint8Array.of(0)), ...boxes);
}

export interface Assertion { label: string; bytes: Uint8Array }

export const cborAssertion = (label: string, value: unknown): Assertion =>
  ({ label, bytes: superbox(UUID.cbor, label, box('cbor', encode(m(value)))) });

export const fileAssertion = (label: string, mime: string, data: Uint8Array): Assertion =>
  ({ label, bytes: superbox(UUID.embeddedFile, label, box('bfdb', Uint8Array.of(0), toUtf8(mime), Uint8Array.of(0)), box('bidb', data)) });

/** A hashed URI to a JUMBF superbox: the hash covers the superbox without its own 8-byte header. */
export async function hashedUri(url: string, superboxBytes: Uint8Array): Promise<Cbor> {
  return m({ url, hash: await sha256(superboxBytes.subarray(8)) });
}

export const assertionUri = (a: Assertion) => hashedUri(`self#jumbf=c2pa.assertions/${a.label}`, a.bytes);

export interface ManifestSpec {
  label: string;
  assertions: Assertion[];
  pki: Pki;
  /** Leave an assertion in the store without listing it in the claim. */
  unlisted?: Assertion[];
  /** Claim version: 2 (default) or 1. */
  version?: 1 | 2;
  /** Changes the assertion bytes after the claim was signed. */
  tamper?: (label: string, bytes: Uint8Array) => Uint8Array;
  /** A COSE structure off the profile: no tag 18; the chain also under the text label; the chain in both buckets. */
  cose?: 'untagged' | 'text-label-too' | 'both-buckets';
  /** Flips one bit of the signature value. */
  breakSignature?: boolean;
}

/** A standard manifest: assertion store, claim, signature (COSE_Sign1 tagged, EdDSA, x5chain protected). */
export async function manifest(spec: ManifestSpec): Promise<Uint8Array> {
  const refs: Cbor[] = [];
  for (const a of spec.assertions) refs.push(await assertionUri(a));
  const signatureUrl = `self#jumbf=/c2pa/${spec.label}/c2pa.signature`;
  const claim = spec.version === 1
    ? m({ claim_generator: 'fishifry-testkit/1', claim_generator_info: [{ name: 'fishifry testkit' }], signature: signatureUrl, assertions: refs, 'dc:format': 'image/jpeg', instanceID: `xmp:iid:${spec.label}`, alg: 'sha256' })
    : m({ instanceID: `xmp:iid:${spec.label}`, claim_generator_info: { name: 'fishifry testkit' }, signature: signatureUrl, created_assertions: refs, alg: 'sha256' });
  const claimBytes = encode(claim);
  const x5chain = [spec.pki.signerCert, ...(spec.pki.chain ?? [])];
  const protectedHeader = new Map<Cbor, Cbor>([[1, spec.pki.signer.alg === 'ES256' ? -7 : -8], [33, x5chain]]);
  if (spec.cose === 'text-label-too') protectedHeader.set('x5chain', x5chain);
  const unprotectedHeader = new Map<Cbor, Cbor>();
  if (spec.cose === 'both-buckets') unprotectedHeader.set(33, x5chain);
  const protectedBytes = encode(protectedHeader);
  const signature = await signRaw(spec.pki.signer, toBeSigned(protectedBytes, claimBytes));
  if (spec.breakSignature) signature[signature.length - 1]! ^= 1;
  const sign1: Cbor = [protectedBytes, unprotectedHeader, null, signature];
  const cose = encode(spec.cose === 'untagged' ? sign1 : new Tagged(18, sign1));
  const stored = [...spec.assertions, ...(spec.unlisted ?? [])].map((a) => (spec.tamper ? spec.tamper(a.label, a.bytes) : a.bytes));
  return superbox(
    UUID.manifest, spec.label,
    superbox(UUID.assertions, 'c2pa.assertions', ...stored),
    superbox(UUID.claim, spec.version === 1 ? 'c2pa.claim' : 'c2pa.claim.v2', box('cbor', claimBytes)),
    superbox(UUID.signature, 'c2pa.signature', box('cbor', cose)),
  );
}

export const store = (...manifests: Uint8Array[]) => superbox(UUID.store, 'c2pa', ...manifests);

// ---- embedding ----------------------------------------------------------------------------------------

/** APP11 segments carrying one JUMBF box, split as JPEG XT prescribes; `chunk` is the payload per segment. */
export function app11(jumbf: Uint8Array, chunk = 60000, en = 0x0211): Uint8Array {
  const header = jumbf.subarray(0, 8);
  const body = jumbf.subarray(8);
  const parts: Uint8Array[] = [];
  for (let o = 0, z = 1; o < body.length || z === 1; o += chunk, z++) {
    const piece = body.subarray(o, o + chunk);
    const segment = new Uint8Array(4 + 8 + 8 + piece.length);
    const view = new DataView(segment.buffer);
    view.setUint16(0, 0xffeb);
    view.setUint16(2, segment.length - 2);
    view.setUint16(4, 0x4a50);
    view.setUint16(6, en);
    view.setUint32(8, z);
    segment.set(header, 12);
    segment.set(piece, 20);
    parts.push(segment);
  }
  return concat(parts);
}

const SOI = Uint8Array.of(0xff, 0xd8);
const APP0 = fromHex('ffe000104a46494600010100000100010000');

/** A JPEG-shaped file: SOI, APP0, [APP11 store], the given scan bytes, EOI. Returns where the store lies. */
export function jpeg(storeBytes: Uint8Array | undefined, scan: Uint8Array, extra: Uint8Array = new Uint8Array(0)): { file: Uint8Array; start: number; length: number } {
  const segments = storeBytes ? app11(storeBytes) : new Uint8Array(0);
  const sos = concat([fromHex('ffda0008010100003f00'), scan, Uint8Array.of(0xff, 0xd9)]);
  const file = concat([SOI, APP0, extra, segments, sos]);
  return { file, start: SOI.length + APP0.length + extra.length, length: segments.length };
}

/**
 * Everything a signed JPEG needs, settled in a fixed number of passes so the data hash covers the final bytes.
 * `widen` makes the exclusion run that many bytes past the APP11 segments, into bytes the hash then leaves out.
 */
export async function signedJpeg(
  build: (binding: Assertion) => Promise<Uint8Array>,
  scan: Uint8Array,
  extra: Uint8Array = new Uint8Array(0),
  widen = 0,
): Promise<Uint8Array> {
  let start = 0;
  let length = 0;
  let hash: Uint8Array = new Uint8Array(32);
  for (let pass = 0; pass < 4; pass++) {
    const binding = cborAssertion('c2pa.hash.data', { exclusions: [{ start, length: length + widen }], name: 'jumbf manifest', alg: 'sha256', hash, pad: new Uint8Array(0) });
    const built = jpeg(await build(binding), scan, extra);
    const outside = concat([built.file.subarray(0, built.start), built.file.subarray(built.start + built.length + widen)]);
    const wanted = await sha256(outside);
    if (built.start === start && built.length === length && wanted.every((v, i) => v === hash[i])) return built.file;
    start = built.start;
    length = built.length;
    hash = wanted;
  }
  throw new Error('the test vector did not settle');
}

/**
 * An MP4-shaped file: ftyp, the C2PA uuid box, moov, mdat. The BMFF hash excludes the C2PA box and mfra, the two
 * exclusions C2PA A.5.5 requires. `extra` adds exclusions to the list without changing the hash.
 */
export async function signedMp4(build: (binding: Assertion) => Promise<Uint8Array>, media: Uint8Array, version: 2 | 3 = 3, extra: unknown[] = [], brands = 'isomisomiso2mp41'): Promise<Uint8Array> {
  const ftyp = box('ftyp', fromAscii(brands.slice(0, 4)), Uint8Array.of(0, 0, 2, 0), fromAscii(brands.slice(4)));
  const moov = box('moov', box('mvhd', new Uint8Array(100)));
  const mdat = box('mdat', media);
  const c2pa = (storeBytes: Uint8Array) => box('uuid', fromHex(C2PA_BMFF_UUID), Uint8Array.of(0, 0, 0, 0), toUtf8('manifest'), Uint8Array.of(0), new Uint8Array(8), storeBytes);
  const exclusions = [{ xpath: '/uuid', data: [{ offset: 8, value: fromHex(C2PA_BMFF_UUID) }] }, { xpath: '/mfra' }, ...extra];
  let hash: Uint8Array = new Uint8Array(32);
  for (let pass = 0; pass < 4; pass++) {
    const binding = cborAssertion(`c2pa.hash.bmff.v${version}`, { exclusions, alg: 'sha256', hash, name: 'jumbf manifest' });
    const uuidBox = c2pa(await build(binding));
    const moovAt = ftyp.length + uuidBox.length;
    const wanted = await sha256(concat([u64be(0), ftyp, u64be(moovAt), moov, u64be(moovAt + moov.length), mdat]));
    if (wanted.every((v, i) => v === hash[i])) return concat([ftyp, uuidBox, moov, mdat]);
    hash = wanted;
  }
  throw new Error('the test vector did not settle');
}

const PNG_SIGNATURE = fromHex('89504e470d0a1a0a');

export function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  new DataView(out.buffer).setUint32(0, data.length);
  out.set(fromAscii(type), 4);
  out.set(data, 8);
  return out; // the CRC is left zero: W5 does not decode the picture
}

export function png(storeBytes: Uint8Array | undefined): Uint8Array {
  return concat([
    PNG_SIGNATURE,
    pngChunk('IHDR', fromHex('00000001000000010802000000')),
    ...(storeBytes ? [pngChunk('caBX', storeBytes)] : []),
    pngChunk('IDAT', fromHex('789c6360000000020001')),
    pngChunk('IEND', new Uint8Array(0)),
  ]);
}

/** A signed PNG: the data hash leaves out the whole caBX chunk (length, type, data, CRC), as C2PA 16.3.1.4 says. */
export async function signedPng(build: (binding: Assertion) => Promise<Uint8Array>): Promise<Uint8Array> {
  const start = PNG_SIGNATURE.length + 12 + 13;
  let length = 0;
  let hash: Uint8Array = new Uint8Array(32);
  for (let pass = 0; pass < 4; pass++) {
    const binding = cborAssertion('c2pa.hash.data', { exclusions: [{ start, length }], name: 'jumbf manifest', alg: 'sha256', hash, pad: new Uint8Array(0) });
    const storeBytes = await build(binding);
    const file = png(storeBytes);
    const wanted = await sha256(concat([file.subarray(0, start), file.subarray(start + 12 + storeBytes.length)]));
    if (length === 12 + storeBytes.length && wanted.every((v, i) => v === hash[i])) return file;
    length = 12 + storeBytes.length;
    hash = wanted;
  }
  throw new Error('the test vector did not settle');
}

/** A signed WebP-shaped file: RIFF, one VP8 chunk, the C2PA chunk last. The data hash leaves out the C2PA chunk. */
export async function signedWebp(build: (binding: Assertion) => Promise<Uint8Array>, media: Uint8Array): Promise<Uint8Array> {
  const chunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(8 + data.length + (data.length & 1));
    out.set(fromAscii(type), 0);
    new DataView(out.buffer).setUint32(4, data.length, true);
    out.set(data, 8);
    return out;
  };
  const vp8 = chunk('VP8 ', media);
  const start = 12 + vp8.length;
  let length = 0;
  let hash: Uint8Array = new Uint8Array(32);
  for (let pass = 0; pass < 4; pass++) {
    const binding = cborAssertion('c2pa.hash.data', { exclusions: [{ start, length }], name: 'jumbf manifest', alg: 'sha256', hash, pad: new Uint8Array(0) });
    const c2pa = chunk('C2PA', await build(binding));
    const head = new Uint8Array(12);
    head.set(fromAscii('RIFF'), 0);
    new DataView(head.buffer).setUint32(4, 4 + vp8.length + c2pa.length, true);
    head.set(fromAscii('WEBP'), 8);
    const wanted = await sha256(concat([head, vp8]));
    if (length === c2pa.length && wanted.every((v, i) => v === hash[i])) return concat([head, vp8, c2pa]);
    length = c2pa.length;
    hash = wanted;
  }
  throw new Error('the test vector did not settle');
}

/** A signed TIFF-shaped file, little-endian: one directory with ImageWidth and the C2PA entry, the store after it. */
export async function signedTiff(build: (binding: Assertion) => Promise<Uint8Array>): Promise<Uint8Array> {
  const start = 8 + 2 + 2 * 12 + 4;
  let length = 0;
  let hash: Uint8Array = new Uint8Array(32);
  for (let pass = 0; pass < 4; pass++) {
    const binding = cborAssertion('c2pa.hash.data', { exclusions: [{ start, length }], name: 'jumbf manifest', alg: 'sha256', hash, pad: new Uint8Array(0) });
    const storeBytes = await build(binding);
    const head = new Uint8Array(start);
    const view = new DataView(head.buffer);
    head.set(fromHex('49492a0008000000'), 0);
    view.setUint16(8, 2, true);
    view.setUint16(10, 256, true); view.setUint16(12, 3, true); view.setUint32(14, 1, true); view.setUint32(18, 1, true);
    view.setUint16(22, 0xcd41, true); view.setUint16(24, 7, true); view.setUint32(26, storeBytes.length, true); view.setUint32(30, start, true);
    const wanted = await sha256(head);
    if (length === storeBytes.length && wanted.every((v, i) => v === hash[i])) return concat([head, storeBytes]);
    length = storeBytes.length;
    hash = wanted;
  }
  throw new Error('the test vector did not settle');
}

/** An XMP packet declaring an IPTC digital source type, as an APP1 segment. */
export function xmpApp1(sourceType: string): Uint8Array {
  const packet = toUtf8(
    'http://ns.adobe.com/xap/1.0/\0<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
    `<rdf:Description xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" Iptc4xmpExt:DigitalSourceType="http://cv.iptc.org/newscodes/digitalsourcetype/${sourceType}"/>` +
    '</rdf:RDF></x:xmpmeta>',
  );
  const segment = new Uint8Array(4 + packet.length);
  new DataView(segment.buffer).setUint16(0, 0xffe1);
  new DataView(segment.buffer).setUint16(2, packet.length + 2);
  segment.set(packet, 4);
  return segment;
}
