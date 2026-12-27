// The claim signature: COSE_Sign1 (RFC 9052) with a detached payload, as C2PA 12.3 profiles it.

import * as asn1 from './asn1.ts';
import { equal } from './bytes.ts';
import { Tagged, bin, decode, encode, get, isMap, list } from './cbor.ts';
import type { Cbor } from './cbor.ts';
import { ecdsaSize, parseCertificate, verifyWithKey } from './x509.ts';
import type { Certificate, KeyUse } from './x509.ts';

export interface Signature {
  alg: number;
  algName: string;
  use: KeyUse | undefined;
  /** Signer first, then the certificates supplied with it. */
  chain: Certificate[];
  protectedBytes: Uint8Array;
  signature: Uint8Array;
  /** True when a time-stamp is attached. W5 does not validate it. */
  hasTimeStamp: boolean;
  /** Certificate status of each stapled OCSP response, read without validating the response's own signature. */
  stapledStatus: ('good' | 'revoked' | 'unknown' | 'unreadable')[];
}

const ALGS: Record<number, { name: string; use: KeyUse }> = {
  [-7]: { name: 'ES256', use: { kind: 'ecdsa', hash: 'SHA-256' } },
  [-35]: { name: 'ES384', use: { kind: 'ecdsa', hash: 'SHA-384' } },
  [-36]: { name: 'ES512', use: { kind: 'ecdsa', hash: 'SHA-512' } },
  [-9]: { name: 'ESP256', use: { kind: 'ecdsa', hash: 'SHA-256' } },
  [-51]: { name: 'ESP384', use: { kind: 'ecdsa', hash: 'SHA-384' } },
  [-52]: { name: 'ESP512', use: { kind: 'ecdsa', hash: 'SHA-512' } },
  [-37]: { name: 'PS256', use: { kind: 'rsa-pss', hash: 'SHA-256', salt: 32 } },
  [-38]: { name: 'PS384', use: { kind: 'rsa-pss', hash: 'SHA-384', salt: 48 } },
  [-39]: { name: 'PS512', use: { kind: 'rsa-pss', hash: 'SHA-512', salt: 64 } },
  [-8]: { name: 'EdDSA', use: { kind: 'ed25519' } },
};

/** The key size each ECDSA algorithm is paired with (12.3: P-256 with ES256, P-384 with ES384, P-521 with ES512). */
const ECDSA_SIZE: Record<number, number> = { [-7]: 32, [-9]: 32, [-35]: 48, [-51]: 48, [-36]: 66, [-52]: 66 };

function certificates(v: Cbor | undefined): Uint8Array[] {
  if (v instanceof Uint8Array) return [v];
  return list(v).filter((x): x is Uint8Array => x instanceof Uint8Array);
}

/** certStatus of every SingleResponse in an OCSPResponse: [0] good, [1] revoked, [2] unknown. */
function ocspStatus(response: Uint8Array): ('good' | 'revoked' | 'unknown' | 'unreadable')[] {
  try {
    const top = asn1.parse(response);
    const basic = top.children[1]?.children[0]?.children[1];
    if (!basic) return ['unreadable'];
    const data = asn1.parse(basic.body).children[0];
    const responses = data?.children.find((c) => c.cls === 0 && c.tag === 16 && c.children.every((r) => r.tag === 16 && r.children.length >= 3));
    if (!responses || responses.children.length === 0) return ['unreadable'];
    return responses.children.map((single) => {
      const status = single.children[1];
      if (!status || status.cls !== 2) return 'unreadable';
      return status.tag === 0 ? 'good' : status.tag === 1 ? 'revoked' : 'unknown';
    });
  } catch {
    return ['unreadable'];
  }
}

export function parseSignature(bytes: Uint8Array): Signature {
  let v = decode(bytes);
  // C2PA 12.3.3: "All digital signatures in C2PA structures shall be a COSE_Sign1_Tagged structure".
  if (!(v instanceof Tagged) || v.tag !== 18) throw new Error('the claim signature is not a COSE_Sign1_Tagged structure (CBOR tag 18)');
  v = v.value;
  if (!Array.isArray(v) || v.length !== 4) throw new Error('the claim signature is not a COSE_Sign1 structure');
  const protectedBytes = bin(v[0]);
  const unprotectedHeader = v[1];
  const signature = bin(v[3]);
  if (!protectedBytes || !signature) throw new Error('the COSE_Sign1 structure lacks its protected header or signature');
  if (v[2] !== null) throw new Error('the COSE_Sign1 payload is not nil: C2PA signatures are detached');
  const protectedHeader = protectedBytes.length > 0 ? decode(protectedBytes) : new Map<Cbor, Cbor>();
  if (!isMap(protectedHeader)) throw new Error('the COSE protected header is not a map');
  const alg = get(protectedHeader, 1);
  if (typeof alg !== 'number') throw new Error('the COSE protected header has no algorithm');
  // C2PA 13.2: exactly one credential in the union of both buckets; the same label in both buckets is rejected;
  // the same chain under label 33 and under the text label x5chain is one credential, and label 33 is the one used.
  const p33 = get(protectedHeader, 33);
  const u33 = get(unprotectedHeader, 33);
  const pText = get(protectedHeader, 'x5chain');
  const uText = get(unprotectedHeader, 'x5chain');
  if ((p33 !== undefined && u33 !== undefined) || (pText !== undefined && uText !== undefined)) {
    throw new Error('the signature carries its certificate in both the protected and the unprotected header');
  }
  const by33 = p33 ?? u33;
  const byText = pText ?? uText;
  if (by33 === undefined && byText === undefined) throw new Error('the signature carries no certificate');
  if (by33 !== undefined && byText !== undefined) {
    const a = certificates(by33);
    const b = certificates(byText);
    if (a.length !== b.length || a.some((der, i) => !equal(der, b[i]!))) throw new Error('the signature carries two different certificate chains');
  }
  const chain = certificates(by33 ?? byText).map((der) => parseCertificate(der));
  if (chain.length === 0) throw new Error('the signature carries no certificate');
  const known = ALGS[alg];
  const rVals = get(unprotectedHeader, 'rVals');
  const stapled = list(get(rVals, 'ocspVals')).flatMap((r) => (r instanceof Uint8Array ? ocspStatus(r) : ['unreadable' as const]));
  return {
    alg,
    algName: known?.name ?? `COSE algorithm ${alg}`,
    use: known?.use,
    chain,
    protectedBytes,
    signature,
    hasTimeStamp: get(unprotectedHeader, 'sigTst') !== undefined || get(unprotectedHeader, 'sigTst2') !== undefined,
    stapledStatus: stapled,
  };
}

/** Sig_structure of RFC 9052 4.4 for COSE_Sign1 with empty external data. */
export function toBeSigned(protectedBytes: Uint8Array, payload: Uint8Array): Uint8Array {
  return encode(['Signature1', protectedBytes, new Uint8Array(0), payload]);
}

/** Verifies the signature over the claim bytes with the signer's key. */
export async function verifySignature(sig: Signature, claimBytes: Uint8Array): Promise<{ ok: boolean; detail: string }> {
  const signer = sig.chain[0]!;
  if (!sig.use) {
    const mlDsa = sig.alg === -48 || sig.alg === -49 || sig.alg === -50;
    return { ok: false, detail: `${mlDsa ? `ML-DSA (COSE algorithm ${sig.alg})` : sig.algName} is not an algorithm W5 can verify: WebCrypto on the three targets does not offer it` };
  }
  if (sig.use.kind === 'ecdsa') {
    const size = ecdsaSize(signer);
    if (!size || size !== ECDSA_SIZE[sig.alg]) return { ok: false, detail: `${sig.algName} does not match the curve of the signer's key` };
    if (sig.signature.length !== size * 2) return { ok: false, detail: `the ${sig.algName} signature is not ${size * 2} bytes` };
  }
  try {
    const ok = await verifyWithKey(signer, sig.use, sig.signature, toBeSigned(sig.protectedBytes, claimBytes));
    return { ok, detail: ok ? `${sig.algName} signature over the claim verifies with the key of "${signer.name}"` : `the ${sig.algName} signature does not verify over the claim` };
  } catch (error) {
    return { ok: false, detail: `the signature could not be checked: ${error instanceof Error ? error.message : String(error)}` };
  }
}
