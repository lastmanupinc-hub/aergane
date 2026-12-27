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

export interface Key { privateKey: CryptoKey; spki: Uint8Array }

/** An Ed25519 key pair from a 32-byte seed. */
export async function ed25519(seed: Uint8Array): Promise<Key> {
  const pkcs8 = concat([fromHex('302e020100300506032b657004220420'), seed]);
  const extractable = await crypto.subtle.importKey('pkcs8', plain(pkcs8), { name: 'Ed25519' }, true, ['sign']);
  const jwk = await crypto.subtle.exportKey('jwk', extractable);
  const x = Uint8Array.from(atob(jwk.x!.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  return { privateKey: extractable, spki: concat([fromHex('302a300506032b6570032100'), x]) };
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
  const algorithm = asn1.seq(asn1.oidDer(OID.ed25519));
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
  const signature = new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, spec.issuer.privateKey, plain(tbs)));
  return asn1.seq(tbs, algorithm, asn1.bitString(signature));
}

export interface Pki {
  root: Key;
  rootCert: Uint8Array;
  anchor: Certificate;
  signer: Key;
  signerCert: Uint8Array;
}

/** A root CA and one claim-signing certificate under it. `overrides` changes the signing certificate. */
export async function pki(overrides: Partial<CertSpec> = {}, rootSeed = 1, signerSeed = 2): Promise<Pki> {
  const root = await ed25519(seed(rootSeed));
  const signer = await ed25519(seed(signerSeed));
  const rootCert = await certificate({ cn: `Test Root ${rootSeed}`, serial: 1, subject: root, issuerCn: `Test Root ${rootSeed}`, issuer: root, ca: true });
  const signerCert = await certificate({
    cn: 'Test Camera', serial: 2, subject: signer, issuerCn: `Test Root ${rootSeed}`, issuer: root,
    eku: [OID.c2paClaimSigning], ...overrides,
  });
  return { root, rootCert, anchor: parseCertificate(rootCert), signer, signerCert };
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
  const protectedBytes = encode(new Map<Cbor, Cbor>([[1, -8], [33, [spec.pki.signerCert]]]));
  const signature = new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, spec.pki.signer.privateKey, plain(toBeSigned(protectedBytes, claimBytes))));
  const cose = encode(new Tagged(18, [protectedBytes, new Map<Cbor, Cbor>(), null, signature]));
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

/** Everything a signed JPEG needs, settled in a fixed number of passes so the data hash covers the final bytes. */
export async function signedJpeg(
  build: (binding: Assertion) => Promise<Uint8Array>,
  scan: Uint8Array,
  extra: Uint8Array = new Uint8Array(0),
): Promise<Uint8Array> {
  let start = 0;
  let length = 0;
  let hash: Uint8Array = new Uint8Array(32);
  for (let pass = 0; pass < 4; pass++) {
    const binding = cborAssertion('c2pa.hash.data', { exclusions: [{ start, length }], name: 'jumbf manifest', alg: 'sha256', hash, pad: new Uint8Array(0) });
    const built = jpeg(await build(binding), scan, extra);
    const outside = concat([built.file.subarray(0, built.start), built.file.subarray(built.start + built.length)]);
    const wanted = await sha256(outside);
    if (built.start === start && built.length === length && wanted.every((v, i) => v === hash[i])) return built.file;
    start = built.start;
    length = built.length;
    hash = wanted;
  }
  throw new Error('the test vector did not settle');
}

/** An MP4-shaped file: ftyp, the C2PA uuid box, moov, mdat. The BMFF hash excludes the C2PA box and ftyp. */
export async function signedMp4(build: (binding: Assertion) => Promise<Uint8Array>, media: Uint8Array, version: 2 | 3 = 3): Promise<Uint8Array> {
  const ftyp = box('ftyp', fromAscii('isom'), Uint8Array.of(0, 0, 2, 0), fromAscii('isomiso2mp41'));
  const moov = box('moov', box('mvhd', new Uint8Array(100)));
  const mdat = box('mdat', media);
  const c2pa = (storeBytes: Uint8Array) => box('uuid', fromHex(C2PA_BMFF_UUID), Uint8Array.of(0, 0, 0, 0), toUtf8('manifest'), Uint8Array.of(0), new Uint8Array(8), storeBytes);
  const exclusions = [{ xpath: '/uuid', data: [{ offset: 8, value: fromHex(C2PA_BMFF_UUID) }] }, { xpath: '/ftyp' }];
  let hash: Uint8Array = new Uint8Array(32);
  for (let pass = 0; pass < 4; pass++) {
    const binding = cborAssertion(`c2pa.hash.bmff.v${version}`, { exclusions, alg: 'sha256', hash, name: 'jumbf manifest' });
    const uuidBox = c2pa(await build(binding));
    const moovAt = ftyp.length + uuidBox.length;
    const wanted = await sha256(concat([u64be(moovAt), moov, u64be(moovAt + moov.length), mdat]));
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
