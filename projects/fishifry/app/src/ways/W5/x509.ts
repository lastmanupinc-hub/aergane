// X.509 as C2PA profiles it (specification 13.5): parsing, the signature of one certificate by its issuer,
// and a chain from the signer to a trust anchor. WebCrypto does the mathematics; nothing else is trusted.

import * as asn1 from './asn1.ts';
import type { Node } from './asn1.ts';
import { equal, plain, utf8 } from './bytes.ts';

export const OID = {
  ecPublicKey: '1.2.840.10045.2.1',
  p256: '1.2.840.10045.3.1.7',
  p384: '1.3.132.0.34',
  p521: '1.3.132.0.35',
  rsa: '1.2.840.113549.1.1.1',
  rsaPss: '1.2.840.113549.1.1.10',
  ed25519: '1.3.101.112',
  ecdsaSha256: '1.2.840.10045.4.3.2',
  ecdsaSha384: '1.2.840.10045.4.3.3',
  ecdsaSha512: '1.2.840.10045.4.3.4',
  rsaSha256: '1.2.840.113549.1.1.11',
  rsaSha384: '1.2.840.113549.1.1.12',
  rsaSha512: '1.2.840.113549.1.1.13',
  sha256: '2.16.840.1.101.3.4.2.1',
  sha384: '2.16.840.1.101.3.4.2.2',
  sha512: '2.16.840.1.101.3.4.2.3',
  basicConstraints: '2.5.29.19',
  keyUsage: '2.5.29.15',
  extKeyUsage: '2.5.29.37',
  anyExtKeyUsage: '2.5.29.37.0',
  c2paClaimSigning: '1.3.6.1.4.1.62558.2.1',
  timeStamping: '1.3.6.1.5.5.7.3.8',
  ocspSigning: '1.3.6.1.5.5.7.3.9',
  commonName: '2.5.4.3',
  organization: '2.5.4.10',
} as const;

export interface Certificate {
  der: Uint8Array;
  tbs: Uint8Array;
  version: number;
  signatureAlgorithm: string;
  signatureParameters: Node | undefined;
  signature: Uint8Array;
  issuer: Uint8Array;
  subject: Uint8Array;
  /** Common name and organisation of the subject, for the evidence. */
  name: string;
  notBefore: number;
  notAfter: number;
  spki: Uint8Array;
  keyAlgorithm: string;
  keyCurve: string;
  hasUniqueIds: boolean;
  ca: boolean;
  /** pathLenConstraint of basicConstraints, when present. */
  pathLen: number | undefined;
  keyUsage: Uint8Array | undefined;
  extKeyUsage: string[] | undefined;
  /** Critical extensions other than basicConstraints, keyUsage and extKeyUsage: W5 does not process them. */
  unprocessedCritical: string[];
}

function readName(name: Node): string {
  const found: Record<string, string> = {};
  for (const rdn of name.children) {
    for (const pair of rdn.children) {
      const type = asn1.oid(pair.children[0]);
      const value = pair.children[1];
      if (value && (type === OID.commonName || type === OID.organization)) found[type] = utf8(value.body);
    }
  }
  const cn = found[OID.commonName];
  const o = found[OID.organization];
  return cn && o ? `${cn} (${o})` : cn ?? o ?? 'unnamed subject';
}

export function parseCertificate(der: Uint8Array): Certificate {
  const cert = asn1.parse(der);
  const [tbs, sigAlg, sigValue] = cert.children;
  if (!tbs || !sigAlg || !sigValue || cert.children.length !== 3) throw new Error('not an X.509 certificate');
  const f = tbs.children.slice();
  let version = 1;
  if (f[0] && f[0].cls === 2 && f[0].tag === 0) {
    version = (asn1.smallInt(f[0].children[0]) ?? 0) + 1;
    f.shift();
  }
  const [, , issuer, validity, subject, spki] = f;
  if (!issuer || !validity || !subject || !spki) throw new Error('an X.509 certificate lacks a required field');
  const signature = asn1.bits(sigValue);
  if (!signature) throw new Error('an X.509 certificate has no signature value');
  const out: Certificate = {
    der,
    tbs: tbs.raw,
    version,
    signatureAlgorithm: asn1.oid(sigAlg.children[0]),
    signatureParameters: sigAlg.children[1],
    signature,
    issuer: issuer.raw,
    subject: subject.raw,
    name: readName(subject),
    notBefore: asn1.time(validity.children[0]),
    notAfter: asn1.time(validity.children[1]),
    spki: spki.raw,
    keyAlgorithm: asn1.oid(spki.children[0]?.children[0]),
    keyCurve: asn1.oid(spki.children[0]?.children[1]),
    hasUniqueIds: false,
    ca: false,
    pathLen: undefined,
    keyUsage: undefined,
    extKeyUsage: undefined,
    unprocessedCritical: [],
  };
  for (const extra of f.slice(6)) {
    if (extra.cls !== 2) continue;
    if (extra.tag === 1 || extra.tag === 2) out.hasUniqueIds = true;
    if (extra.tag !== 3) continue;
    for (const ext of extra.children[0]?.children ?? []) {
      const id = asn1.oid(ext.children[0]);
      const value = ext.children[ext.children.length - 1];
      if (!value || value.tag !== 4) continue;
      const flag = ext.children.length === 3 ? ext.children[1] : undefined;
      const critical = !!flag && flag.cls === 0 && flag.tag === 1 && flag.body[0] !== 0;
      if (id !== OID.basicConstraints && id !== OID.keyUsage && id !== OID.extKeyUsage) {
        if (critical) out.unprocessedCritical.push(id);
        continue;
      }
      const inner = asn1.parse(value.body);
      if (id === OID.basicConstraints) {
        out.ca = inner.children[0]?.tag === 1 && inner.children[0].body[0] !== 0;
        const length = inner.children.find((c) => c.cls === 0 && c.tag === 2);
        if (length) out.pathLen = asn1.smallInt(length) ?? 0;
      }
      if (id === OID.keyUsage) out.keyUsage = asn1.bits(inner);
      if (id === OID.extKeyUsage) out.extKeyUsage = inner.children.map((c) => asn1.oid(c));
    }
  }
  return out;
}

const digitalSignature = (c: Certificate) => !!c.keyUsage && c.keyUsage.length > 0 && (c.keyUsage[0]! & 0x80) !== 0;
const keyCertSign = (c: Certificate) => !!c.keyUsage && c.keyUsage.length > 0 && (c.keyUsage[0]! & 0x04) !== 0;

const HASH_BY_OID: Record<string, string> = { [OID.sha256]: 'SHA-256', [OID.sha384]: 'SHA-384', [OID.sha512]: 'SHA-512' };
const CURVE: Record<string, { name: string; size: number }> = {
  [OID.p256]: { name: 'P-256', size: 32 },
  [OID.p384]: { name: 'P-384', size: 48 },
  [OID.p521]: { name: 'P-521', size: 66 },
};

/** ECDSA-Sig-Value (DER) to the fixed-width r || s that WebCrypto verifies. */
function ecdsaRaw(derSignature: Uint8Array, size: number): Uint8Array {
  const node = asn1.parse(derSignature);
  const r = asn1.unsigned(node.children[0]);
  const s = asn1.unsigned(node.children[1]);
  if (!r || !s || r.length > size || s.length > size) throw new Error('an ECDSA signature value is malformed');
  const out = new Uint8Array(size * 2);
  out.set(r, size - r.length);
  out.set(s, size * 2 - s.length);
  return out;
}

/** The key as rsaEncryption SPKI, which every WebCrypto imports, whatever OID the certificate used. */
function rsaSpki(spki: Uint8Array): Uint8Array {
  const node = asn1.parse(spki);
  const key = node.children[1];
  if (!key) throw new Error('an RSA key is malformed');
  return asn1.seq(asn1.seq(asn1.oidDer(OID.rsa), asn1.nul()), key.raw);
}

function rsaModulusBits(spki: Uint8Array): number {
  const key = asn1.bits(asn1.parse(spki).children[1]);
  const modulus = key ? asn1.unsigned(asn1.parse(key).children[0]) : undefined;
  if (!modulus || modulus.length === 0) throw new Error('an RSA key is malformed');
  let top = modulus[0]!;
  let bits = modulus.length * 8;
  while (bits > 0 && (top & 0x80) === 0) { top <<= 1; bits--; }
  return bits;
}

export type KeyUse =
  | { kind: 'ecdsa'; hash: string }
  | { kind: 'rsa-pkcs1'; hash: string }
  | { kind: 'rsa-pss'; hash: string; salt: number }
  | { kind: 'ed25519' };

/** Verifies `signature` over `data` with the certificate's key. ECDSA signatures are r || s. */
export async function verifyWithKey(cert: Certificate, use: KeyUse, signature: Uint8Array, data: Uint8Array): Promise<boolean> {
  const subtle = crypto.subtle;
  if (use.kind === 'ecdsa') {
    const curve = CURVE[cert.keyCurve];
    if (cert.keyAlgorithm !== OID.ecPublicKey || !curve) throw new Error('the key is not an EC key on P-256, P-384 or P-521');
    const key = await subtle.importKey('spki', plain(cert.spki), { name: 'ECDSA', namedCurve: curve.name }, false, ['verify']);
    return subtle.verify({ name: 'ECDSA', hash: use.hash }, key, plain(signature), plain(data));
  }
  if (use.kind === 'ed25519') {
    if (cert.keyAlgorithm !== OID.ed25519) throw new Error('the key is not an Ed25519 key');
    const key = await subtle.importKey('spki', plain(cert.spki), { name: 'Ed25519' }, false, ['verify']);
    return subtle.verify({ name: 'Ed25519' }, key, plain(signature), plain(data));
  }
  if (cert.keyAlgorithm !== OID.rsa && cert.keyAlgorithm !== OID.rsaPss) throw new Error('the key is not an RSA key');
  // C2PA 12.3.1 and 13.5.1.1: an RSA key has a modulus of at least 2048 bits.
  const bits = rsaModulusBits(cert.spki);
  if (bits < 2048) throw new Error(`the RSA key has a modulus of ${bits} bits, below the 2048 the specification requires`);
  const name = use.kind === 'rsa-pss' ? 'RSA-PSS' : 'RSASSA-PKCS1-v1_5';
  const key = await subtle.importKey('spki', plain(rsaSpki(cert.spki)), { name, hash: use.hash }, false, ['verify']);
  const params = use.kind === 'rsa-pss' ? { name, saltLength: use.salt } : { name };
  return subtle.verify(params, key, plain(signature), plain(data));
}

export function ecdsaSize(cert: Certificate): number | undefined {
  return CURVE[cert.keyCurve]?.size;
}

/** True when `issuer`'s key signed `cert`. Throws for an algorithm outside the C2PA profile or WebCrypto. */
export async function signedBy(cert: Certificate, issuer: Certificate): Promise<boolean> {
  const alg = cert.signatureAlgorithm;
  if (alg === OID.ecdsaSha256 || alg === OID.ecdsaSha384 || alg === OID.ecdsaSha512) {
    const hash = alg === OID.ecdsaSha256 ? 'SHA-256' : alg === OID.ecdsaSha384 ? 'SHA-384' : 'SHA-512';
    const size = ecdsaSize(issuer);
    if (!size) throw new Error('the issuer key is not on P-256, P-384 or P-521');
    return verifyWithKey(issuer, { kind: 'ecdsa', hash }, ecdsaRaw(cert.signature, size), cert.tbs);
  }
  if (alg === OID.rsaSha256 || alg === OID.rsaSha384 || alg === OID.rsaSha512) {
    const hash = alg === OID.rsaSha256 ? 'SHA-256' : alg === OID.rsaSha384 ? 'SHA-384' : 'SHA-512';
    return verifyWithKey(issuer, { kind: 'rsa-pkcs1', hash }, cert.signature, cert.tbs);
  }
  if (alg === OID.rsaPss) {
    let hash: string | undefined;
    let salt = 20;
    for (const p of cert.signatureParameters?.children ?? []) {
      if (p.cls === 2 && p.tag === 0) hash = HASH_BY_OID[asn1.oid(p.children[0]?.children[0])];
      if (p.cls === 2 && p.tag === 2) salt = asn1.smallInt(p.children[0]) ?? salt;
    }
    if (!hash) throw new Error('an RSASSA-PSS certificate signature does not use SHA-256, SHA-384 or SHA-512');
    return verifyWithKey(issuer, { kind: 'rsa-pss', hash, salt }, cert.signature, cert.tbs);
  }
  if (alg === OID.ed25519) return verifyWithKey(issuer, { kind: 'ed25519' }, cert.signature, cert.tbs);
  throw new Error(`certificate signature algorithm ${alg} is outside what W5 verifies`);
}

export interface ChainResult {
  ok: boolean;
  /** Why not, or which anchor and how. */
  detail: string;
  /** The certificates walked, signer first, for the evidence. */
  path: string[];
}

/** The requirements of 13.5 on the certificate that signs a claim. Returns the first one not met. */
export function signerProfile(c: Certificate): string | undefined {
  if (c.version !== 3) return 'the signing certificate is not X.509 v3';
  if (c.unprocessedCritical.length > 0) return `the signing certificate carries a critical extension W5 does not process (${c.unprocessedCritical.join(', ')})`;
  if (c.hasUniqueIds) return 'the signing certificate carries a unique identifier field';
  if (c.ca) return 'the signing certificate asserts cA';
  if (!c.keyUsage) return 'the signing certificate has no key usage extension';
  if (!digitalSignature(c)) return 'the signing certificate does not assert digitalSignature';
  if (keyCertSign(c)) return 'the signing certificate asserts keyCertSign';
  if (!c.extKeyUsage || c.extKeyUsage.length === 0) return 'the signing certificate has no extended key usage';
  if (c.extKeyUsage.includes(OID.anyExtKeyUsage)) return 'the signing certificate asserts anyExtendedKeyUsage';
  if (c.extKeyUsage.includes(OID.timeStamping) || c.extKeyUsage.includes(OID.ocspSigning)) {
    return 'the signing certificate is a time-stamping or OCSP certificate';
  }
  if (!c.extKeyUsage.includes(OID.c2paClaimSigning)) {
    return 'the signing certificate lacks the C2PA claim-signing purpose (1.3.6.1.4.1.62558.2.1), the one purpose the bundled trust list is for';
  }
  return undefined;
}

const within = (c: Certificate, at: number) => at >= c.notBefore && at <= c.notAfter;
const day = (ms: number) => (Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : 'unreadable date');

/**
 * Walks from the signer through the certificates supplied with the signature to one of `anchors`.
 * Every certificate on the way must be inside its validity period at `at`, each issuer must be a CA, and each
 * signature must verify. An anchor may be a root or a subordinate CA; an anchor is never trusted as a signer.
 */
export async function chainToAnchor(
  chain: readonly Certificate[],
  anchors: readonly Certificate[],
  at: number,
): Promise<ChainResult> {
  const signer = chain[0];
  if (!signer) return { ok: false, detail: 'no signing certificate is present', path: [] };
  const path: string[] = [];
  let current = signer;
  for (let depth = 0; depth < 10; depth++) {
    path.push(current.name);
    if (!within(current, at)) {
      return { ok: false, detail: `certificate "${current.name}" is valid ${day(current.notBefore)} to ${day(current.notAfter)}, not on ${day(at)}`, path };
    }
    // RFC 5280 6.1.4: the issuer is a CA (k), may sign certificates when it states a key usage (n), and has no more
    // CA certificates below it than its path length allows (l, m). 4.2: an unrecognised critical extension rejects.
    // `depth` is the number of CA certificates already on the path below the candidate issuer.
    const mayIssue = (c: Certificate) =>
      c.ca && c.version === 3 && c.unprocessedCritical.length === 0 && (!c.keyUsage || keyCertSign(c)) && (c.pathLen === undefined || c.pathLen >= depth);
    const candidates = (pool: readonly Certificate[]) => pool.filter((c) => equal(c.subject, current.issuer));
    for (const anchor of candidates(anchors)) {
      if (!mayIssue(anchor) || !within(anchor, at)) continue;
      let good = false;
      try { good = await signedBy(current, anchor); } catch { good = false; }
      if (good) {
        path.push(`${anchor.name} [trust anchor]`);
        return { ok: true, detail: `chains to trust anchor "${anchor.name}"`, path };
      }
    }
    let next: Certificate | undefined;
    for (const candidate of candidates(chain.slice(1))) {
      if (candidate === current || !mayIssue(candidate)) continue;
      let good = false;
      try { good = await signedBy(current, candidate); } catch { good = false; }
      if (good) { next = candidate; break; }
    }
    if (!next) return { ok: false, detail: `no trust anchor issued "${current.name}" or any certificate above it`, path };
    current = next;
  }
  return { ok: false, detail: 'the certificate chain is longer than ten certificates', path };
}

export function parsePemBundle(pem: string): Certificate[] {
  const out: Certificate[] = [];
  const re = /-----BEGIN CERTIFICATE-----([A-Za-z0-9+/=\s]+)-----END CERTIFICATE-----/g;
  for (let m = re.exec(pem); m; m = re.exec(pem)) {
    const bin = atob(m[1]!.replace(/\s+/g, ''));
    const der = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) der[i] = bin.charCodeAt(i);
    out.push(parseCertificate(der));
  }
  return out;
}
