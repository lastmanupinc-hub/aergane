// Way W5, provenance verdict: the file's own signed or declared history says what was done.
//
// What settles a state (F-0010; W5 answers from the record alone, basis 'original' or 'record', never a reversal):
// - Nothing declared, or a declaration that is not signed (IPTC Digital Source Type in XMP), or content
//   credentials that do not pass every step below: NO_DETERMINISTIC_OUTCOME. A declaration is not proof.
// - Content credentials (C2PA) that pass every step: claim, claim signature, assertion hashes, signing
//   credential chained to the C2PA Trust List and inside its validity period, hard binding to these bytes:
//     the record proves a step and carries the file opened before it (the parent ingredient's own bytes, bound
//       by hash)                                                             -> COMPLIANCE, those bytes returned
//     the record proves the media was created by generative AI, from nothing -> VIOLATION (un-AI): nothing earlier exists
//     the record lists every action, none of them the step, from a creation  -> COMPLIANCE, the file is its own original
//   anything short of that (also: only a thumbnail of the opened file)       -> NO_DETERMINISTIC_OUTCOME, naming the gap
// The steps W5 does not perform are listed in manifest.ts and repeated in every finding's evidence.

import { HEAD_LENGTH, detect } from '../../core/signature.ts';
import type { Finding, MediaInput, Operation, Way } from '../../core/types.ts';
import { UUID, parseStore } from './jumbf.ts';
import type { SuperBox } from './jumbf.ts';
import { READABLE, locate } from './locate.ts';
import { sourceName, validateManifest } from './manifest.ts';
import type { Action, Ingredient, Options, Report } from './manifest.ts';
import { C2PA_TRUST_LIST_PEM, C2PA_TRUST_LIST_RETRIEVED } from './trustlist.ts';
import { parsePemBundle } from './x509.ts';
import type { Certificate } from './x509.ts';
import { declaredSourceTypes } from './xmp.ts';

const OPERATIONS: readonly Operation[] = ['unfilter', 'un-ai'];

/** Digital source types that say a trained model made or changed the media (IPTC NewsCodes; C2PA 16.4.1.4.5). */
const AI_SOURCES = new Set(['trainedAlgorithmicMedia', 'compositeWithTrainedAlgorithmicMedia', 'compositeSynthetic', 'trainedAlgorithmicData']);
/** Source types that say the media was captured or digitised, with no model named in their definition. */
const CAPTURE_SOURCES = new Set(['digitalCapture', 'negativeFilm', 'positiveFilm', 'print']);
/** Actions that are a filter in the sense of F-0010: colour, tone, smoothing, sharpening, overlay. */
const FILTER_ACTIONS = new Set(['c2pa.filtered', 'c2pa.adjustedColor', 'c2pa.color_adjustments', 'c2pa.enhanced', 'c2pa.drawing', 'c2pa.addedText', 'c2pa.placed']);
const FILTER_SOURCES = new Set(['algorithmicallyEnhanced']);
/** Actions that are neither a filter nor, unless a source type says so, an AI step. Every other action is of unknown nature. */
const NEUTRAL_ACTIONS = new Set([
  'c2pa.created', 'c2pa.opened', 'c2pa.cropped', 'c2pa.resized', 'c2pa.resized.proportional', 'c2pa.orientation',
  'c2pa.converted', 'c2pa.transcoded', 'c2pa.repackaged', 'c2pa.published', 'c2pa.edited.metadata', 'c2pa.trimmed',
  'c2pa.changedSpeed', 'c2pa.watermarked', 'c2pa.watermarked.bound', 'c2pa.watermarked.unbound', 'c2pa.redacted',
  'c2pa.reviewed', 'c2pa.dubbed', 'c2pa.mastered', 'c2pa.mixed', 'c2pa.remixed', 'c2pa.translated',
]);

const WORD: Record<Operation, { step: string; steps: string; before: string }> = {
  unfilter: { step: 'filter', steps: 'filter steps', before: 'before the filter' },
  'un-ai': { step: 'AI step', steps: 'AI steps', before: 'before the AI step' },
};

interface Link { report: Report; parent: Ingredient | undefined }

const say = (a: Action) => `${a.action}${a.source ? ` (${a.source})` : ''}${a.agent ? ` by ${a.agent}` : ''}`;
const who = (r: Report) => `"${r.signer}"${r.generator ? `, made with "${r.generator}"` : ''}`;

function stepsOf(op: Operation, r: Report): Action[] {
  return op === 'un-ai'
    ? r.actions.filter((a) => AI_SOURCES.has(a.source))
    : r.actions.filter((a) => FILTER_ACTIONS.has(a.action) || FILTER_SOURCES.has(a.source));
}

/** The first reason this manifest falls short of proving that no such step happened in it, or undefined. */
function gap(op: Operation, link: Link, isRoot: boolean): string | undefined {
  const r = link.report;
  if (!r.hasActions) return `the record signed by ${who(r)} lists no actions`;
  if (!r.allActionsIncluded) return `the record signed by ${who(r)} does not state that it lists every action (allActionsIncluded is not true), so an unlisted step is possible`;
  if (op === 'un-ai' && r.aiDisclosure) return `the record signed by ${who(r)} carries an AI disclosure without saying which step used the model`;
  for (const a of r.actions) {
    const neutral = NEUTRAL_ACTIONS.has(a.action) && !FILTER_SOURCES.has(a.source) &&
      (op === 'un-ai' ? a.source === '' || CAPTURE_SOURCES.has(a.source) || a.action === 'c2pa.created' : a.action === 'c2pa.created' || !AI_SOURCES.has(a.source));
    if (!neutral) return `the record lists ${say(a)}, which does not say whether it was ${op === 'un-ai' ? 'done by a trained model' : 'a filter'}`;
  }
  const others = r.ingredients.filter((i) => i.relationship !== 'parentOf');
  if (others.length > 0) return `the record lists ${others.length} component or input ingredient(s), whose own history W5 does not examine`;
  if (isRoot) {
    const first = r.opener;
    if (!first || first.action !== 'c2pa.created' || link.parent) {
      return link.parent
        ? `the earliest proven record opens an existing file ("${link.parent.title || 'untitled'}") whose own history is ${link.parent.manifestProblem ?? 'not recorded: it carried no content credentials'}`
        : `the earliest proven record does not begin with a creation (c2pa.created)`;
    }
    if (op === 'un-ai' && !CAPTURE_SOURCES.has(first.source)) {
      return first.source === 'computationalCapture'
        ? 'the record says the media is a multi-frame computational capture, which by the IPTC definition may be merged using non-generative AI'
        : `the record gives the source type "${first.source || 'none'}", which does not state a capture free of a trained model`;
    }
  }
  return undefined;
}

function decide(op: Operation, chain: Link[], base: string[], notChecked: string[]): Finding {
  const w = WORD[op];
  const proven = chain.filter((_, i) => chain.slice(0, i + 1).every((l) => l.report.trusted));
  const active = chain[0]!.report;
  let j = -1;
  proven.forEach((l, i) => { if (stepsOf(op, l.report).length > 0) j = i; });
  const history = proven.map((l, i) => `${i === 0 ? 'this file' : `ancestor ${i}`}: signed by ${who(l.report)}; actions: ${l.report.actions.map(say).join(', ') || 'none listed'}`);
  const evidence = [...base, ...history];

  if (j >= 0) {
    const link = proven[j]!;
    const r = link.report;
    const steps = stepsOf(op, r).map(say).join(', ');
    const first = r.opener;
    if (op === 'un-ai' && first?.action === 'c2pa.created' && first.source === 'trainedAlgorithmicMedia') {
      // Created de novo by a generative model. An input the record lists (an inputTo or componentOf ingredient)
      // could be an earlier version of the media, so the violation stands only when the record lists none.
      if (r.ingredients.length === 0) {
        return {
          way: 'W5', operation: op, state: 'DETERMINISTIC_VIOLATION',
          condition: `The signed record of ${who(r)} says this media was created by generative AI (c2pa.created, trainedAlgorithmicMedia) and lists nothing it was made from: it was generated, not captured, so no media from before the AI step ever existed.`,
          evidence: [
            ...evidence,
            'C2PA 16.4.1.2: an asset "created de novo (for example ... generating the media by a generative AI model)" carries c2pa.created as its first action; IPTC trainedAlgorithmicMedia: "Digital media created algorithmically using an Artificial Intelligence model trained on captured content"',
            ...notChecked,
          ],
          requirement: 'Nothing can supply an earlier version: none exists. Only a different file, captured rather than generated, would have one.',
        };
      }
      return {
        way: 'W5', operation: op, state: 'NO_DETERMINISTIC_OUTCOME',
        condition: `The signed record of ${who(r)} says this media was created by generative AI (c2pa.created, trainedAlgorithmicMedia) from ${r.ingredients.length} listed input(s). The record does not say whether one of them is an earlier version of this media.`,
        evidence: [...evidence, ...r.ingredients.map((i) => `listed input: ${i.label}, ${i.relationship}, "${i.title || 'untitled'}"${i.format ? `, ${i.format}` : ''}`), ...notChecked],
        requirement: `The inputs the generator was given. Whoever generated the media${r.generator ? ` with "${r.generator}"` : ''} holds them.`,
      };
    }
    const earlier = link.parent?.data;
    const media = earlier ? detect(earlier.bytes.subarray(0, HEAD_LENGTH)) : undefined;
    if (link.parent && earlier && media?.ok) {
      const p = link.parent;
      const next = chain[j + 1];
      const own = !p.manifest
        ? `the ingredient ${p.manifestProblem ? `names credentials of its own that are unusable (${p.manifestProblem})` : 'carried no content credentials'}: what happened to it before it was opened is not recorded`
        : next && next.report.trusted
          ? `the ingredient's own credentials, signed by ${who(next.report)}, record no ${w.step}`
          : `the ingredient's own credentials are not proven (${next?.report.failure ?? 'not read'}): what happened to it before it was opened is not proven`;
      return {
        way: 'W5', operation: op, state: 'DETERMINISTIC_COMPLIANCE',
        condition: `The signed record of ${who(r)} says the file "${p.title || 'untitled'}" was opened and then changed by ${steps}. The record carries that file as it was when it was opened, ${w.before}; it is returned.`,
        evidence: [
          ...evidence,
          `the earlier media is the data of ingredient ${p.label} (assertion ${earlier.from}), ${earlier.bytes.length} bytes, bound by hash to the signed claim; its first bytes say: ${media.container.detail}`,
          'C2PA 16.5.3: parentOf means "The current asset is a derived asset or asset rendition of this ingredient"; 16.5.8.1: the data field is how "the data of the ingredient is provided ... embedded into the C2PA Manifest"; Table 4: c2pa.opened means "An existing asset was opened and is being set as the parentOf ingredient"',
          own,
          ...notChecked,
        ],
        output: {
          bytes: earlier.bytes,
          mime: media.container.mime,
          note: `"${p.title || 'untitled'}" as the content credentials carry it: the opened file itself, byte for byte, ${earlier.bytes.length} bytes.`,
        },
      };
    }
    const thumbnail = link.parent?.thumbnail;
    const carried = earlier
      ? `carries data for it that is not a readable picture or video (${media && !media.ok ? media.reason : 'unreadable'})`
      : thumbnail
        ? 'carries only a thumbnail of it, a reduced picture and not the file itself'
        : 'does not carry that file';
    return {
      way: 'W5', operation: op, state: 'NO_DETERMINISTIC_OUTCOME',
      condition: link.parent
        ? `The signed record of ${who(r)} proves a ${w.step} (${steps}) applied to the file "${link.parent.title || 'untitled'}", but ${carried}.`
        : `The signed record of ${who(r)} proves a ${w.step} (${steps}) but records no earlier version of the media.`,
      evidence: [
        ...evidence,
        ...(thumbnail && !earlier ? [`thumbnail of the opened file: ${thumbnail.mime || 'no media type'}, ${thumbnail.bytes.length} bytes (assertion ${thumbnail.from}); C2PA 16.5.10: a thumbnail is there "to help establish the state of the ingredient at the time of import"; it is not returned`] : []),
        ...notChecked,
      ],
      requirement: link.parent
        ? `The file "${link.parent.title || 'untitled'}" that was opened ${w.before}. Whoever made the change${r.generator ? ` with "${r.generator}"` : ''} holds it.`
        : `The media as it was ${w.before}. Whoever made it${r.generator ? ` with "${r.generator}"` : ''} holds it, if it was kept.`,
    };
  }

  let reason: string | undefined;
  if (proven.length < chain.length) {
    const broken = chain[proven.length]!.report;
    reason = `the earlier history is not proven: the credentials of an ancestor ("${broken.signer || broken.label}") fail a step: ${broken.failure}`;
  }
  for (let i = 0; i < proven.length && !reason; i++) reason = gap(op, proven[i]!, i === proven.length - 1);
  if (!reason) {
    return {
      way: 'W5', operation: op, state: 'DETERMINISTIC_COMPLIANCE',
      condition: `The signed record proves no ${w.step} was applied: it begins with a creation, states that every action is listed, and lists none that is a ${w.step}. The file is its own original: these bytes, unchanged, are the answer.`,
      evidence: [
        ...evidence,
        'C2PA 16.4.1.3: with allActionsIncluded true "the claim generator is stating that all actions performed on the asset are described in the actions assertion(s)"; the hard binding proves these bytes are the ones that were signed',
        ...notChecked,
      ],
    };
  }
  return {
    way: 'W5', operation: op, state: 'NO_DETERMINISTIC_OUTCOME',
    condition: `The signed record of ${who(active)} lists no ${w.step}, but does not prove there was none: ${reason}.`,
    evidence: [...evidence, ...notChecked],
    requirement: `A signed record that begins at the creation of the media, states that it lists every action, and names each one. Only the tools that made and changed the file can issue it; or the file as it was ${w.before}, from whoever holds it.`,
  };
}

function unsettled(op: Operation, condition: string, evidence: string[], requirement: string): Finding {
  return { way: 'W5', operation: op, state: 'NO_DETERMINISTIC_OUTCOME', condition, evidence, requirement };
}

const PROOF_REQUIREMENT =
  'Content credentials (C2PA) for these exact bytes, signed by a signer on the C2PA Trust List inside its validity period, in a form W5 validates. ' +
  'The camera or tool that made the file issues them; if it did not, nothing in the file can stand in for them.';

export interface Config {
  /** Trust anchors for the claim-signing purpose. Default: the bundled C2PA Trust List snapshot. */
  anchors?: readonly Certificate[];
  anchorsName?: string;
  /**
   * The validation time in milliseconds since 1970. C2PA 14.8.2 judges a credential without a usable time-stamp at
   * "the current time at validation"; the core contract names no source for it, so it is injectable here.
   * Default: the device clock, read once per probe; every finding says which source was used and the day it gave.
   */
  now?: () => number;
}

let bundled: Certificate[] | undefined;

function bundledAnchors(): Certificate[] {
  if (!bundled) bundled = parsePemBundle(C2PA_TRUST_LIST_PEM);
  return bundled;
}

export function createWay(config: Config = {}): Way {
  return {
    id: 'W5',
    async probe(input: MediaInput): Promise<Finding[]> {
      const options: Options = {
        anchors: config.anchors ?? bundledAnchors(),
        anchorsName: config.anchorsName ?? `C2PA Trust List, snapshot of ${C2PA_TRUST_LIST_RETRIEVED}`,
        now: (config.now ?? Date.now)(),
        nowSource: config.now ? 'a time supplied by the caller' : 'the clock of this device',
      };
      const format = input.container?.format ?? 'unknown';

      let declared: string[] = [];
      try { declared = await declaredSourceTypes(input); } catch { declared = []; }
      const declaredLines = declared.map((uri) => `declared in XMP, unsigned (Iptc4xmpExt:DigitalSourceType): ${uri}`);
      const declaredNote = declared.length > 0
        ? ` Its metadata declares the source type "${declared.map(sourceName).join('", "')}", but that metadata is not signed: anyone can write, change or remove it, so it proves nothing either way.`
        : '';
      const both = (condition: string, evidence: string[], requirement: string) =>
        OPERATIONS.map((op) => unsettled(op, condition + declaredNote, [...evidence, ...declaredLines], requirement));

      let located;
      try {
        located = await locate(input);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return both(`W5 could not read the ${format} container to look for content credentials: ${message}.`, [`container: ${format}`], PROOF_REQUIREMENT);
      }
      if (!located) {
        return both(
          `W5 has no rule for finding content credentials in a ${format} file (it reads ${READABLE}).`,
          [`container: ${format}`],
          `The same media in a container that carries content credentials (${READABLE}), with them intact.`,
        );
      }
      if (located.stores.length === 0) {
        return both(
          'The file carries no content credentials (no embedded C2PA manifest). Their absence proves nothing: most files have none, and they are lost when a file is re-saved without them.',
          [`searched: ${located.how}; found: none`, 'not searched: a manifest kept outside the file (by link or sidecar); the app makes no network call'],
          PROOF_REQUIREMENT,
        );
      }
      if (located.stores.length > 1) {
        return both(
          `The file carries ${located.stores.length} embedded manifest stores; C2PA 14.5.2.1 says they "shall all be considered as invalid".`,
          [`searched: ${located.how}; found: ${located.stores.length}`],
          PROOF_REQUIREMENT,
        );
      }

      const storeBytes = located.stores[0]!.bytes;
      const carried = located.stores[0]!.carried;
      let store: SuperBox;
      try {
        store = parseStore(storeBytes);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return both(`The file carries content credentials that cannot be parsed: ${message}.`, [`found in: ${located.how}, ${storeBytes.length} bytes`], PROOF_REQUIREMENT);
      }
      const manifests = store.children.filter((c) => c.type === UUID.manifest || c.type === UUID.manifestOld || c.type === UUID.update || c.type === UUID.compressed);
      const activeBox = manifests[manifests.length - 1];
      if (!activeBox) return both('The file carries a manifest store with no manifest in it.', [`found in: ${located.how}`], PROOF_REQUIREMENT);

      const active = await validateManifest(storeBytes, store, activeBox, options, input, carried);
      const base = [
        `content credentials found in: ${located.how}, ${storeBytes.length} bytes, ${manifests.length} manifest(s); active manifest: the last`,
        ...active.steps,
      ];
      if (!active.trusted || !active.bound) {
        const says = active.actions.length > 0 ? [`declared, not proven: ${active.actions.map(say).join(', ')}`] : [];
        return both(
          `The file carries content credentials, but they do not stand as proof: ${active.failure ?? 'a validation step did not pass'}.`,
          [...base, `failed: ${active.failure ?? 'unknown step'}`, ...says],
          PROOF_REQUIREMENT,
        );
      }

      // Follow the parent ingredient's own manifest, and its parent's, as far as the store holds them.
      const chain: Link[] = [{ report: active, parent: active.ingredients.find((i) => i.relationship === 'parentOf') }];
      const seen = new Set<SuperBox>([activeBox]);
      for (let at = chain[0]!; at.parent?.manifest && !seen.has(at.parent.manifest) && chain.length < 16; ) {
        seen.add(at.parent.manifest);
        const report = await validateManifest(storeBytes, store, at.parent.manifest, options, undefined);
        at = { report, parent: report.ingredients.find((i) => i.relationship === 'parentOf') };
        chain.push(at);
        if (!report.trusted) break;
      }
      const notChecked = active.steps.filter((s) => s.startsWith('not checked:'));
      const proofSteps = base.filter((s) => !s.startsWith('not checked:'));
      return OPERATIONS.map((op) => {
        const finding = decide(op, chain, proofSteps, notChecked);
        return declaredLines.length > 0 ? { ...finding, evidence: [...finding.evidence, ...declaredLines] } : finding;
      });
    },
  };
}

export const way: Way = createWay();
