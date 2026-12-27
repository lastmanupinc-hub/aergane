// Validates one C2PA manifest and reads what it says. Each step is named; a state is only ever built on the
// steps listed in `steps`. The order follows C2PA 14 (Validation):
//   claim -> claim signature -> assertions (hashed URIs) -> signing credential (profile, chain, trust anchor,
//   validity at the validation time, stapled revocation status) -> hard binding to the file (active manifest).
// Not performed: time-stamp validation (an attached time-stamp is ignored, so validity is judged at the
// validation time, as 14.8 prescribes for an ignored time-stamp); online revocation queries; validation of a
// stapled OCSP response's own signature; update and compressed manifests; redaction bookkeeping.

import type { MediaInput } from '../../core/types.ts';
import { isHardBinding, validateBinding } from './binding.ts';
import { digest, equal, hashAlg } from './bytes.ts';
import { bin, decode, get, isMap, list, str } from './cbor.ts';
import type { Cbor } from './cbor.ts';
import { parseSignature, verifySignature } from './cose.ts';
import { UUID, content, embeddedFile, resolve } from './jumbf.ts';
import type { SuperBox } from './jumbf.ts';
import { chainToAnchor, signerProfile } from './x509.ts';
import type { Certificate } from './x509.ts';

export interface Embedded {
  bytes: Uint8Array;
  mime: string;
  /** Label of the assertion that carries it. */
  from: string;
}

export interface Ingredient {
  label: string;
  relationship: string;
  title: string;
  format: string;
  /** The ingredient's own manifest in this store, when the reference resolves and its hash matches. */
  manifest: SuperBox | undefined;
  /** Why the ingredient's own manifest is not usable, when it names one. */
  manifestProblem: string | undefined;
  /** The ingredient's own bytes, when the record embeds them. */
  data: Embedded | undefined;
  /** The ingredient as it looked when it was imported. */
  thumbnail: Embedded | undefined;
  digitalSourceType: string;
}

export interface Action {
  action: string;
  /** Last path segment of the digital source type, or ''. */
  source: string;
  agent: string;
}

export interface Report {
  label: string;
  generator: string;
  signer: string;
  /** Steps that passed, in order. */
  steps: string[];
  /** The first step that did not pass. */
  failure: string | undefined;
  /** Claim, signature, assertions, credential profile, chain to a trust anchor, validity, no stapled revocation. */
  trusted: boolean;
  /** Hard binding matched this file. Undefined for an ingredient's manifest, whose file is not here. */
  bound: boolean | undefined;
  claimVersion: number;
  actions: Action[];
  hasActions: boolean;
  allActionsIncluded: boolean;
  aiDisclosure: boolean;
  ingredients: Ingredient[];
}

export interface Options {
  anchors: readonly Certificate[];
  /** Milliseconds since 1970 at which validity periods are judged. */
  now: number;
  /** Text naming the trust anchors in use, for the evidence. */
  anchorsName: string;
}

export function sourceName(uri: string): string {
  const cut = uri.lastIndexOf('/');
  return cut >= 0 ? uri.slice(cut + 1) : uri;
}

const baseLabel = (label: string) => label.replace(/__\d+$/, '');

interface HashedUri { url: string; alg: string | undefined; hash: Uint8Array }

function hashedUri(v: Cbor | undefined): HashedUri | undefined {
  const url = str(get(v, 'url'));
  const hash = bin(get(v, 'hash'));
  return url && hash ? { url, alg: str(get(v, 'alg')), hash } : undefined;
}

class Fail extends Error {}

export async function validateManifest(
  storeBytes: Uint8Array,
  store: SuperBox,
  manifest: SuperBox,
  options: Options,
  input: MediaInput | undefined,
): Promise<Report> {
  const report: Report = {
    label: manifest.label,
    generator: '',
    signer: '',
    steps: [],
    failure: undefined,
    trusted: false,
    bound: undefined,
    claimVersion: 0,
    actions: [],
    hasActions: false,
    allActionsIncluded: true,
    aiDisclosure: false,
    ingredients: [],
  };
  const isActive = input !== undefined;
  const contents = (box: SuperBox) => storeBytes.subarray(box.bodyStart, box.end);

  /** True when the box a hashed URI points to hashes to the value the URI carries. */
  const hashMatches = async (ref: HashedUri, box: SuperBox, claimAlg: string | undefined): Promise<boolean> => {
    const alg = hashAlg(ref.alg ?? claimAlg);
    if (!alg) throw new Fail(`the reference to ${ref.url} names no supported hash algorithm`);
    return equal(await digest(alg, contents(box)), ref.hash);
  };

  try {
    // ---- the manifest and its claim -------------------------------------------------------------------
    if (manifest.type === UUID.update) throw new Fail('this is an update manifest, which W5 does not validate');
    if (manifest.type === UUID.compressed) throw new Fail('this is a compressed manifest, which W5 does not read');
    if (manifest.type !== UUID.manifest && manifest.type !== UUID.manifestOld) throw new Fail('the box is not a C2PA manifest');
    const claims = manifest.children.filter((c) => c.type === UUID.claim);
    if (claims.length !== 1) throw new Fail(claims.length === 0 ? 'the manifest has no claim' : 'the manifest has more than one claim');
    const claimBox = claims[0]!;
    if (claimBox.label !== 'c2pa.claim.v2' && claimBox.label !== 'c2pa.claim') throw new Fail(`the claim is labelled ${claimBox.label}`);
    report.claimVersion = claimBox.label === 'c2pa.claim.v2' ? 2 : 1;
    const claimContent = content(claimBox, 'cbor');
    if (!claimContent) throw new Fail('the claim has no CBOR content');
    const claimBytes = storeBytes.subarray(claimContent.start, claimContent.end);
    const claim = decode(claimBytes);
    if (!isMap(claim)) throw new Fail('the claim is not a CBOR map');
    const claimAlg = str(get(claim, 'alg'));
    const info = get(claim, 'claim_generator_info');
    const generatorName = str(get(Array.isArray(info) ? info[0] : info, 'name')) ?? str(get(claim, 'claim_generator')) ?? '';
    report.generator = generatorName;
    const signatureUrl = str(get(claim, 'signature'));
    const declared = report.claimVersion === 2
      ? [...list(get(claim, 'created_assertions')), ...list(get(claim, 'gathered_assertions'))]
      : list(get(claim, 'assertions'));
    if (!signatureUrl) throw new Fail('the claim names no signature');
    if (report.claimVersion === 2) {
      if (str(get(claim, 'instanceID')) === undefined || !Array.isArray(get(claim, 'created_assertions')) || !isMap(info) || !str(get(info, 'name'))) {
        throw new Fail('the claim lacks a required field (instanceID, created_assertions or claim_generator_info.name)');
      }
    }
    report.steps.push(`claim: one ${claimBox.label} claim, well-formed CBOR, made by "${generatorName || 'unnamed generator'}"`);

    // ---- the claim signature ---------------------------------------------------------------------------
    const signatureAt = resolve(store, manifest, signatureUrl);
    if (!signatureAt || signatureAt.manifest !== manifest || signatureAt.box.type !== UUID.signature) {
      throw new Fail('the claim signature is missing or lies outside this manifest');
    }
    const signatureContent = content(signatureAt.box, 'cbor');
    if (!signatureContent) throw new Fail('the claim signature has no CBOR content');
    let signature;
    try {
      signature = parseSignature(storeBytes.subarray(signatureContent.start, signatureContent.end));
    } catch (error) {
      throw new Fail(error instanceof Error ? error.message : String(error));
    }
    const signer = signature.chain[0]!;
    report.signer = signer.name;
    const verified = await verifySignature(signature, claimBytes);
    if (!verified.ok) throw new Fail(verified.detail);
    report.steps.push(`claim signature: ${verified.detail}`);

    // ---- the assertions the claim lists ---------------------------------------------------------------
    const assertionStore = manifest.children.find((c) => c.type === UUID.assertions);
    if (!assertionStore) throw new Fail('the manifest has no assertion store');
    const listed = new Map<SuperBox, string>();
    let absent = 0;
    for (const entry of declared) {
      const ref = hashedUri(entry);
      if (!ref) throw new Fail('the claim lists an assertion without a URL or a hash');
      const at = resolve(store, manifest, ref.url);
      if (!at) {
        // In an ingredient's manifest a later manifest may have redacted an assertion; in the active one nothing may be missing.
        if (isActive) throw new Fail(`the claim lists ${ref.url}, which is not in the manifest`);
        absent++;
        continue;
      }
      if (at.manifest !== manifest || !assertionStore.children.includes(at.box)) throw new Fail(`the claim lists ${ref.url}, which lies outside this manifest's assertion store`);
      if (!(await hashMatches(ref, at.box, claimAlg))) throw new Fail(`assertion ${at.box.label} does not hash to the value the signed claim lists: it was changed after signing`);
      listed.set(at.box, at.box.label);
    }
    for (const box of assertionStore.children) {
      if (!listed.has(box)) throw new Fail(`assertion ${box.label} is in the manifest but not listed by the signed claim`);
    }
    report.steps.push(`assertions: ${listed.size} listed by the claim, each hashes to the listed value${absent > 0 ? `; ${absent} listed but absent (redacted)` : ''}; none unlisted`);

    // ---- what the assertions say (read only now that their hashes hold) -------------------------------
    const assertion = (box: SuperBox): Cbor | undefined => {
      const c = content(box, 'cbor');
      if (!c) return undefined;
      try { return decode(storeBytes.subarray(c.start, c.end)); } catch { return undefined; }
    };
    const embedded = async (ref: HashedUri | undefined): Promise<Embedded | undefined> => {
      if (!ref) return undefined;
      const at = resolve(store, manifest, ref.url);
      // The hash sits in an assertion the signed claim lists, so the bytes are bound wherever in the store they lie
      // (an ingredient thumbnail may be the ingredient's own claim thumbnail, in its own manifest).
      if (!at || !(await hashMatches(ref, at.box, claimAlg))) return undefined;
      const file = embeddedFile(storeBytes, at.box);
      return file ? { ...file, from: at.box.label } : undefined;
    };

    let hardBindings: { label: string; value: Cbor }[] = [];
    let firstActions = true;
    for (const [box, label] of listed) {
      const base = baseLabel(label);
      if (isHardBinding(label)) {
        const value = assertion(box);
        if (value === undefined) throw new Fail(`hard binding ${label} is not readable CBOR`);
        hardBindings.push({ label, value });
      } else if (base === 'c2pa.actions' || base === 'c2pa.actions.v2') {
        const value = assertion(box);
        const actions = get(value, 'actions');
        if (!Array.isArray(actions)) throw new Fail(`${label} has no actions list`);
        report.hasActions = true;
        if (get(value, 'allActionsIncluded') !== true) report.allActionsIncluded = false;
        const templates = list(get(value, 'templates'));
        const read = (a: Cbor, inherited: string): void => {
          const name = str(get(a, 'action')) ?? '';
          let source = str(get(a, 'digitalSourceType')) ?? '';
          let agent = get(a, 'softwareAgent');
          for (const t of templates) {
            const of = str(get(t, 'action'));
            if (of !== name && of !== '*') continue;
            if (!source) source = str(get(t, 'digitalSourceType')) ?? '';
            if (agent === undefined) agent = get(t, 'softwareAgent');
          }
          if (!source) source = inherited;
          report.actions.push({ action: name, source: sourceName(source), agent: str(agent) ?? str(get(agent, 'name')) ?? '' });
          for (const r of list(get(a, 'related'))) read(r, source);
        };
        const before = report.actions.length;
        for (const a of actions) read(a, '');
        if (firstActions && report.claimVersion === 2) {
          const first = report.actions[before]?.action;
          if (first !== 'c2pa.created' && first !== 'c2pa.opened') throw new Fail('the first recorded action is neither c2pa.created nor c2pa.opened');
        }
        firstActions = false;
      } else if (base === 'c2pa.ingredient' || /^c2pa\.ingredient\.v\d+$/.test(base)) {
        const value = assertion(box);
        if (!isMap(value)) throw new Fail(`${label} is not readable CBOR`);
        const relationship = str(get(value, 'relationship')) ?? '';
        if (relationship !== 'parentOf' && relationship !== 'componentOf' && relationship !== 'inputTo') throw new Fail(`${label} has no valid relationship`);
        const ingredient: Ingredient = {
          label,
          relationship,
          title: str(get(value, 'dc:title')) ?? str(get(value, 'title')) ?? '',
          format: str(get(value, 'dc:format')) ?? str(get(value, 'format')) ?? '',
          manifest: undefined,
          manifestProblem: undefined,
          data: await embedded(hashedUri(get(value, 'data'))),
          thumbnail: await embedded(hashedUri(get(value, 'thumbnail'))),
          digitalSourceType: sourceName(str(get(value, 'digitalSourceType')) ?? ''),
        };
        const own = hashedUri(get(value, 'activeManifest')) ?? hashedUri(get(value, 'c2pa_manifest'));
        if (own) {
          const at = resolve(store, manifest, own.url);
          if (!at || at.box !== at.manifest || at.box === manifest) ingredient.manifestProblem = 'the ingredient names its own manifest, which is not in this file';
          else if (!(await hashMatches(own, at.box, claimAlg))) ingredient.manifestProblem = 'the ingredient\'s own manifest does not hash to the value the signed record lists';
          else ingredient.manifest = at.box;
        }
        report.ingredients.push(ingredient);
      } else if (base === 'c2pa.ai-disclosure') {
        report.aiDisclosure = true;
      }
    }
    if (report.ingredients.filter((i) => i.relationship === 'parentOf').length > 1) throw new Fail('the manifest lists more than one parent ingredient');
    if (report.actions[0]?.action === 'c2pa.opened' && !report.ingredients.some((i) => i.relationship === 'parentOf')) {
      throw new Fail('the record says an existing asset was opened but lists no parent ingredient');
    }

    // ---- the signing credential ------------------------------------------------------------------------
    const profile = signerProfile(signer);
    if (profile) throw new Fail(`signing credential "${signer.name}": ${profile}`);
    if (signature.stapledStatus.includes('revoked')) throw new Fail(`signing credential "${signer.name}": a stapled OCSP response says it is revoked`);
    const chain = await chainToAnchor(signature.chain, options.anchors, options.now);
    if (!chain.ok) {
      throw new Fail(`signing credential "${signer.name}" is not trusted: ${chain.detail} (${options.anchorsName})`);
    }
    const day = new Date(options.now).toISOString().slice(0, 10);
    report.steps.push(`signing credential: "${signer.name}" meets the C2PA certificate profile and ${chain.detail} (${options.anchorsName}); every certificate on the path is inside its validity period on ${day}`);
    report.steps.push(
      `not checked: ${signature.hasTimeStamp ? 'the attached time-stamp (ignored, so validity is judged today)' : 'no time-stamp is attached'}; ` +
      `revocation online (the app makes no network call)` +
      (signature.stapledStatus.length > 0 ? `; stapled OCSP status read as ${signature.stapledStatus.join(', ')} without validating the response's own signature` : ''),
    );
    report.trusted = true;

    // ---- the hard binding to this file ----------------------------------------------------------------
    if (isActive) {
      if (hardBindings.length !== 1) throw new Fail(hardBindings.length === 0 ? 'the manifest has no hard binding to the file' : 'the manifest has more than one hard binding');
      const binding = hardBindings[0]!;
      let result;
      try {
        result = await validateBinding(input, binding.label, binding.value, claimAlg);
      } catch (error) {
        result = { ok: false, detail: `the hard binding could not be computed: ${error instanceof Error ? error.message : String(error)}` };
      }
      report.bound = result.ok;
      if (!result.ok) throw new Fail(result.detail);
      report.steps.push(`hard binding: ${result.detail}`);
    }
    hardBindings = [];
  } catch (error) {
    if (!(error instanceof Fail)) {
      report.failure = `the manifest could not be read: ${error instanceof Error ? error.message : String(error)}`;
    } else {
      report.failure = error.message;
    }
    if (report.bound === undefined && isActive) report.bound = false;
  }
  return report;
}
