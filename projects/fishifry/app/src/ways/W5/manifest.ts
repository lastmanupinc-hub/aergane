// Validates one C2PA manifest and reads what it says. Each step is named; a state is only ever built on the
// steps listed in `steps`. The order follows C2PA 14 (Validation):
//   claim -> claim signature -> assertions (hashed URIs) -> signing credential (profile, chain, trust anchor,
//   validity at the validation time, stapled revocation status) -> hard binding to the file (active manifest).
// Not performed: time-stamp validation (an attached time-stamp is not validated, so validity is judged at the
// validation time, as 14.8.2 prescribes when no usable time-stamp is present); online revocation queries;
// validation of a stapled OCSP response's own signature; update and compressed manifests; the claim-signature
// method for ingredients with redacted assertions (such an ingredient's record is treated as not proven).

import type { MediaInput } from '../../core/types.ts';
import { isHardBinding, validateBinding } from './binding.ts';
import { digest, equal, hashAlg } from './bytes.ts';
import { bin, decode, get, isMap, list, str } from './cbor.ts';
import type { Cbor } from './cbor.ts';
import { parseSignature, verifySignature } from './cose.ts';
import { UUID, content, embeddedFile, resolve } from './jumbf.ts';
import type { SuperBox } from './jumbf.ts';
import type { Span } from './locate.ts';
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
  /** The one c2pa.created or c2pa.opened action, when the record has it where the specification puts it. */
  opener: Action | undefined;
  allActionsIncluded: boolean;
  aiDisclosure: boolean;
  ingredients: Ingredient[];
}

export interface Options {
  anchors: readonly Certificate[];
  /** Milliseconds since 1970 at which validity periods are judged. */
  now: number;
  /** Where `now` came from, in words, for the evidence. */
  nowSource: string;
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
  carried: readonly Span[] = [],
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
    opener: undefined,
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
    const assertionStores = manifest.children.filter((c) => c.type === UUID.assertions);
    if (assertionStores.length !== 1) throw new Fail(assertionStores.length === 0 ? 'the manifest has no assertion store' : 'the manifest has more than one assertion store');
    const assertionStore = assertionStores[0]!;
    // 14.11.3.3: a claim that redacts one of its own assertions is rejected.
    for (const r of list(get(claim, 'redacted_assertions'))) {
      const url = str(r) ?? '';
      if (!url.startsWith('self#jumbf=/c2pa/') || url.startsWith(`self#jumbf=/c2pa/${manifest.label}/`)) throw new Fail('the claim redacts one of its own assertions');
    }
    type Group = 'created_assertions' | 'gathered_assertions' | 'assertions';
    const createdCount = report.claimVersion === 2 ? list(get(claim, 'created_assertions')).length : 0;
    const listed = new Map<SuperBox, { label: string; group: Group }>();
    for (let i = 0; i < declared.length; i++) {
      const ref = hashedUri(declared[i]);
      if (!ref) throw new Fail('the claim lists an assertion without a URL or a hash');
      const at = resolve(store, manifest, ref.url);
      // 14.10.4.1. An assertion a later manifest redacted is absent or zeroed: W5 has no claim-signature method
      // (14.11.3.3.1) for that case, so such an ancestor's record is not proven.
      if (!at) throw new Fail(`the claim lists ${ref.url}, which is not in the manifest or is ambiguous${isActive ? '' : ' (removed or redacted after signing)'}`);
      if (at.manifest !== manifest || !assertionStore.children.includes(at.box)) throw new Fail(`the claim lists ${ref.url}, which lies outside this manifest's assertion store`);
      if (!(await hashMatches(ref, at.box, claimAlg))) throw new Fail(`assertion ${at.box.label} does not hash to the value the signed claim lists: it was changed after signing`);
      const group: Group = report.claimVersion === 2 ? (i < createdCount ? 'created_assertions' : 'gathered_assertions') : 'assertions';
      if (!listed.has(at.box)) listed.set(at.box, { label: at.box.label, group });
    }
    for (const box of assertionStore.children) {
      if (!listed.has(box)) throw new Fail(`assertion ${box.label} is in the manifest but not listed by the signed claim`);
    }
    report.steps.push(`assertions: ${listed.size} listed by the claim, each present and hashing to the listed value; none unlisted`);

    // ---- what the assertions say (read only now that their hashes hold) -------------------------------
    const assertion = (box: SuperBox): Cbor | undefined => {
      const c = content(box, 'cbor');
      if (!c) return undefined;
      // 14.10.4.1: an assertion whose content is not well-formed CBOR rejects the claim.
      try { return decode(storeBytes.subarray(c.start, c.end)); } catch { throw new Fail(`assertion ${box.label} is not well-formed CBOR`); }
    };
    /** 14.10.4.3: a hashed URI inside an assertion must resolve and match; one that points outside the file is not fetched. */
    const embedded = async (ref: HashedUri | undefined, what: string): Promise<Embedded | undefined> => {
      if (!ref || !ref.url.startsWith('self#jumbf=')) return undefined;
      const at = resolve(store, manifest, ref.url);
      if (!at) throw new Fail(`${what} points to ${ref.url}, which is not in the file`);
      // The hash sits in an assertion the signed claim lists, so the bytes are bound wherever in the store they lie.
      if (!(await hashMatches(ref, at.box, claimAlg))) throw new Fail(`${what} does not hash to the value the signed record lists: it was changed after signing`);
      const file = embeddedFile(storeBytes, at.box);
      return file ? { ...file, from: at.box.label } : undefined;
    };

    let hardBindings: { label: string; value: Cbor }[] = [];
    const firstSeen = new Set<Group>();
    const ingredientAt = new Map<SuperBox, Ingredient>();
    let openers = 0;
    let opened: Cbor | undefined;
    for (const [box, { label, group }] of listed) {
      const base = baseLabel(label);
      const value = assertion(box);
      if (isHardBinding(label)) {
        if (value === undefined) throw new Fail(`hard binding ${label} is not readable CBOR`);
        hardBindings.push({ label, value });
      } else if (base === 'c2pa.actions' || base === 'c2pa.actions.v2') {
        const actions = get(value, 'actions');
        if (!Array.isArray(actions)) throw new Fail(`${label} has no actions list`);
        const firstOfGroup = !firstSeen.has(group);
        firstSeen.add(group);
        report.hasActions = true;
        if (get(value, 'allActionsIncluded') !== true) report.allActionsIncluded = false;
        const templates = list(get(value, 'templates'));
        const read = (a: Cbor, inherited: string, index: number): void => {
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
          const entry: Action = { action: name, source: sourceName(source), agent: str(agent) ?? str(get(agent, 'name')) ?? '' };
          report.actions.push(entry);
          if (name === 'c2pa.created' || name === 'c2pa.opened') {
            // 14.10.4.2.4: only as the first element of the first actions assertion of its list.
            if (!firstOfGroup || index !== 0) throw new Fail(`${name} is recorded somewhere other than the first place of the first actions assertion`);
            openers++;
            report.opener = entry;
            if (name === 'c2pa.opened') opened = a;
          }
          for (const r of list(get(a, 'related'))) read(r, source, -1);
        };
        actions.forEach((a, i) => read(a, '', i));
      } else if (base === 'c2pa.ingredient' || /^c2pa\.ingredient\.v\d+$/.test(base)) {
        if (!isMap(value)) throw new Fail(`${label} is not readable CBOR`);
        const relationship = str(get(value, 'relationship')) ?? '';
        if (relationship !== 'parentOf' && relationship !== 'componentOf' && relationship !== 'inputTo') throw new Fail(`${label} has no valid relationship`);
        const own = hashedUri(get(value, 'activeManifest')) ?? hashedUri(get(value, 'c2pa_manifest'));
        // 14.11.3.2 and 14.11.3.3.
        if (own && get(value, 'digitalSourceType') !== undefined) throw new Fail(`${label} carries both a manifest reference and a digital source type`);
        if (own && base === 'c2pa.ingredient.v3' && get(value, 'validationResults') === undefined) throw new Fail(`${label} names a manifest without validation results`);
        const ingredient: Ingredient = {
          label,
          relationship,
          title: str(get(value, 'dc:title')) ?? str(get(value, 'title')) ?? '',
          format: str(get(value, 'dc:format')) ?? str(get(value, 'format')) ?? '',
          manifest: undefined,
          manifestProblem: undefined,
          data: await embedded(hashedUri(get(value, 'data')), `the data of ${label}`),
          thumbnail: await embedded(hashedUri(get(value, 'thumbnail')), `the thumbnail of ${label}`),
          digitalSourceType: sourceName(str(get(value, 'digitalSourceType')) ?? ''),
        };
        if (own) {
          const at = resolve(store, manifest, own.url);
          if (!at || at.box !== at.manifest || at.box === manifest) ingredient.manifestProblem = 'the ingredient names its own manifest, which is not in this file';
          else if (!(await hashMatches(own, at.box, claimAlg))) ingredient.manifestProblem = 'the ingredient\'s own manifest does not hash to the value the signed record lists';
          else ingredient.manifest = at.box;
        }
        report.ingredients.push(ingredient);
        ingredientAt.set(box, ingredient);
      } else if (base === 'c2pa.ai-disclosure') {
        report.aiDisclosure = true;
      }
    }
    // 14.10.1.2 and 16.4.1.2: a standard manifest has an actions assertion, and exactly one c2pa.created or c2pa.opened.
    if (report.claimVersion === 2 && !report.hasActions) throw new Fail('the manifest has no actions assertion');
    if (openers > 1 || (report.claimVersion === 2 && openers !== 1)) throw new Fail(openers === 0 ? 'the record begins with neither c2pa.created nor c2pa.opened' : 'the record carries more than one c2pa.created or c2pa.opened');
    if (report.ingredients.filter((i) => i.relationship === 'parentOf').length > 1) throw new Fail('the manifest lists more than one parent ingredient');
    if (opened !== undefined) {
      // 14.10.4.2.4: c2pa.opened names exactly one ingredient of this manifest, and its relationship is parentOf.
      const parameters = get(opened, 'parameters');
      const field = get(parameters, 'ingredients') ?? get(parameters, 'ingredient');
      const refs = Array.isArray(field) ? field : field !== undefined ? [field] : [];
      const ref = refs.length === 1 ? hashedUri(refs[0]) : undefined;
      const at = ref ? resolve(store, manifest, ref.url) : undefined;
      if (!ref || !at || at.manifest !== manifest || !listed.has(at.box) || !(await hashMatches(ref, at.box, claimAlg))) {
        throw new Fail('c2pa.opened does not name exactly one ingredient of this manifest by a matching hashed reference');
      }
      if (ingredientAt.get(at.box)?.relationship !== 'parentOf') throw new Fail('c2pa.opened names an ingredient whose relationship is not parentOf');
    }
    if (hardBindings.length !== 1) throw new Fail(hardBindings.length === 0 ? 'the manifest has no hard binding W5 recognises (14.10.1.2 names the kinds)' : 'the manifest has more than one hard binding');

    // ---- the signing credential ------------------------------------------------------------------------
    const profile = signerProfile(signer);
    if (profile) throw new Fail(`signing credential "${signer.name}": ${profile}`);
    if (signature.stapledStatus.includes('revoked')) throw new Fail(`signing credential "${signer.name}": a stapled OCSP response says it is revoked`);
    const chain = await chainToAnchor(signature.chain, options.anchors, options.now);
    if (!chain.ok) {
      throw new Fail(`signing credential "${signer.name}" is not trusted: ${chain.detail} (${options.anchorsName})`);
    }
    const day = new Date(options.now).toISOString().slice(0, 10);
    report.steps.push(`signing credential: "${signer.name}" meets the C2PA certificate profile and ${chain.detail} (${options.anchorsName}); every certificate on the path is inside its validity period on ${day}, the validation time (${options.nowSource})`);
    report.steps.push(
      `not checked: ${signature.hasTimeStamp ? 'the attached time-stamp (not validated, so validity is judged at the validation time, as C2PA 14.8.2 prescribes without a usable time-stamp)' : 'no time-stamp is attached, so validity is judged at the validation time (C2PA 14.8.2)'}; ` +
      `revocation online (the app makes no network call)` +
      (signature.stapledStatus.length > 0 ? `; stapled OCSP status read as ${signature.stapledStatus.join(', ')} without validating the response's own signature` : '') +
      `; whether what the signer states is true: the proof is who stated it and that nothing changed since`,
    );
    report.trusted = true;

    // ---- the hard binding to this file ----------------------------------------------------------------
    if (isActive) {
      const binding = hardBindings[0]!;
      let result;
      try {
        result = await validateBinding(input, binding.label, binding.value, claimAlg, carried);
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
