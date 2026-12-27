// Every way that was considered for a file, and where each one stands (F-0009, under F-0010's meaning).
//
// This is a record beside the verdicts, never part of them: an entry has no state and no operation, the gate does
// not read it, and F-0010's verdict rule is untouched. It exists so that a person can see the ways that gave
// nothing and why: a way closed for every file (W3: no module, the proof is in tests), a way closed for a kind
// (W4 for video, in the W4 module's own words), a way with nothing to say about this file, a way that is not in
// this build. Findings stay what the way modules produced; nothing here is turned into one.
//
// The ways for a photo somebody else sent, with no original in reach, are W7 to W10 (F-0010). None of them is
// closed: W7 was, while only the original itself could be returned; its proofs stand (test/W7.*) and are why what
// W7 and W8 return is called an estimate.
//
// Which ways were asked is read from the answer (GateResult.probed), never from a list kept here: registering a
// way in ways/registry.ts moves it from "not in this build" to "answered" with no change in this file.

import { videoFindings } from '../ways/W4/index.ts';
import { LAYOUTS } from '../ways/W6/index.ts';
import type { GateResult } from './types.ts';

export type Standing =
  /** The way's module returned findings for this file; they are under the verdicts. */
  | 'answered'
  /** The way's module was asked and returned no finding for this file. */
  | 'nothing-for-this-file'
  /** The way was driven to its end and closed, for every file or for this kind of file. */
  | 'closed'
  /** The way has no module in this build. */
  | 'not-in-this-build'
  /** No way was asked, because the file is not a readable picture or video. */
  | 'not-asked';

export interface Considered {
  way: string;
  /** The way's short name, as the screen labels its findings. Empty for a way the catalogue does not know. */
  name: string;
  /** The way, in words. */
  title: string;
  standing: Standing;
  /** Why it stands there. */
  why: string;
  /** For a closed way: what would open it, and who holds that. */
  requirement?: string;
  /** For a closed way: where the proof or the statement is. */
  source?: string;
}

/** What the page knows about how the file was picked. */
export interface Context {
  /** The device, when fishifry runs in a native shell. */
  platform?: 'android' | 'ios';
  /** The file was chosen together with others (an export folder or several files). */
  withExportSet?: boolean;
}

interface Closed {
  why: string;
  requirement: string;
  source: string;
}

interface Entry {
  id: string;
  name: string;
  title: string;
  /** Closed for every file: the way has no module. */
  closed?: Closed;
  /** Closed for this file's kind, in the module's own words. */
  closedFor?(result: GateResult, context: Context): Closed | undefined;
  /** Why the module had nothing to say about this file. */
  silent?(result: GateResult, context: Context): string;
  /** For a way without a module in this build: what the way would do, and what it takes. Said after the reason. */
  absent?: string;
}

function w4Video(platforms: readonly ('android' | 'ios')[]): Closed {
  const said = platforms.map((platform) => videoFindings(platform)[0]);
  return {
    why: said.map((finding) => finding?.condition ?? '').join(' '),
    requirement: said.map((finding) => finding?.requirement ?? '').join(' '),
    source: 'way W4 (videoFindings); facts: tandem/W4',
  };
}

const NAMINGS = Object.values(LAYOUTS)
  .map((layout) => `${layout.export}: ${layout.pattern}`)
  .join('; ');

/** W7, W8: what they work from. */
const FROM_THE_FILE_ALONE = 'This way works from the file alone: it needs no original and no record.';

/** W7, W8: what they return. Many earlier pictures lead to the same file (proof by execution: test/W7.*.test.ts). */
const AN_ESTIMATE =
  'What it returns is an estimate, shown as "Reversed (estimate)": more than one earlier picture leads to the same file, ' +
  'so a reversal is never called the original.';

/** W7, W8, W10 measure the decoded picture. The gate hands pixels to a way for a picture only (F-0010). */
function noPixels(result: GateResult): string {
  if (result.container?.kind === 'video') {
    return (
      'This way measures the decoded picture, and this build decodes pictures only: ' +
      'no frame of a video is handed to a way. The way was asked and returned no finding for this file.'
    );
  }
  return ASKED_AND_SILENT;
}

const ASKED_AND_SILENT = 'The way was asked and returned no finding for this file.';
const NO_MODULE = 'This build of fishifry has no module for this way, so it was not asked.';

/** The ways of the partition, in way order. */
const CATALOGUE: readonly Entry[] = [
  {
    id: 'W1',
    name: 'stored original',
    title: 'stored original: the device library keeps the pre-edit original beside the edit',
  },
  {
    id: 'W2',
    name: 'embedded original',
    title: 'embedded original: the file itself still carries pre-edit data',
  },
  {
    id: 'W3',
    name: 'declared invertible transform',
    title: 'declared invertible transform: the file states an exact, one-to-one transform',
    closed: {
      why:
        'In the containers fishifry accepts, no field in real use declares a transform that is at once a filter or AI step, ' +
        'stated exactly, and one-to-one on the stored samples. Exact declarations are presentation instructions over ' +
        'untouched samples; records of an applied look are inexact, and the samples under them have been rounded and, ' +
        'in lossy containers, re-coded.',
      requirement:
        'A format owner publishes a field that states an applied look exactly, kept with lossless or reversible storage, ' +
        'and writers use it; or a file in real use that already carries such a declaration. The owners of the formats ' +
        'hold the first; whoever has such a file holds the second.',
      source: 'facts: tandem/W3; proof by execution: test/W3.termination.test.ts',
    },
  },
  {
    id: 'W4',
    name: 'capture without filter or AI',
    title: 'capture without filter or AI: sensor data developed by a fixed pipeline',
    closedFor(result, context) {
      if (result.container?.kind !== 'video') return undefined;
      return w4Video(context.platform ? [context.platform] : ['android', 'ios']);
    },
    silent(result) {
      return (
        `This way speaks only for DNG files, where the sensor mosaic itself is stored; this file is ${result.container?.detail ?? 'not one'}. ` +
        'A rendered picture does not hold its sensor data. Only the device that took it could have kept that, at the moment of capture.'
      );
    },
  },
  {
    id: 'W5',
    name: 'provenance verdict',
    title: 'provenance verdict: the file\'s own signed or declared history says what was done',
  },
  {
    id: 'W6',
    name: 'own export',
    title: 'own export: the person\'s own data export holds the edited copy and the earlier file apart',
    silent(_result, context) {
      return context.withExportSet
        ? `This file's name follows none of the export namings this way knows (${NAMINGS}).`
        : 'This way reads the files chosen together with a file, and this one was chosen alone. ' +
            'Choose the export folder, or several files of it, to ask this way.';
    },
  },
  {
    id: 'W7',
    name: 'blind reversal',
    title: 'blind reversal: find an unknown edit in the file alone and reverse it by fixed mathematics, with no trained model',
    silent: noPixels,
    absent: `${FROM_THE_FILE_ALONE} ${AN_ESTIMATE}`,
  },
  {
    id: 'W8',
    name: 'learned reversal',
    title: 'learned reversal: a trained model with fixed weights finds the edit and reverses it',
    silent: noPixels,
    absent: `${FROM_THE_FILE_ALONE} ${AN_ESTIMATE}`,
  },
  {
    id: 'W9',
    name: 'earlier copy elsewhere',
    title: 'earlier copy elsewhere: the same photo, earlier and unedited, where it was first published',
    absent:
      'This way needs a search service that is asked with the photo, so the photo would leave the device. ' +
      'No such service is connected in this build; its own terms decide whether it may be asked.',
  },
  {
    id: 'W10',
    name: 'generator\'s mark',
    title: 'generator\'s mark: a signal the generating tool put in the pixels, read by a published detector',
    silent: noPixels,
    absent:
      'This way reads a mark that a generating tool puts in the pixels, with the detector that tool\'s maker published. ' +
      'A mark found proves the picture was generated; no mark found proves nothing.',
  },
];

function wayNumber(id: string): number {
  const match = /^W(\d+)$/.exec(id);
  return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
}

/** The catalogue's ways, in way order: id, short name and title. */
export function catalogue(): { way: string; name: string; title: string }[] {
  return CATALOGUE.map((entry) => ({ way: entry.id, name: entry.name, title: entry.title }));
}

/** 'Way W2: embedded original' for a way of the catalogue, 'Way W11' for any other, 'fishifry' for the gate itself. */
export function wayLabel(id: string): string {
  if (id === 'gate') return 'fishifry';
  const entry = CATALOGUE.find((candidate) => candidate.id === id);
  return entry ? `Way ${id}: ${entry.name}` : `Way ${id}`;
}

/**
 * Where every way stands for one answered file, in way order. Ways the gate probed that the catalogue does not
 * know are listed too, so the list never hides a way that spoke.
 */
export function consider(result: GateResult, context: Context = {}): Considered[] {
  const findings = [...result.unfilter.findings, ...result.unAi.findings];
  const countOf = (id: string) => findings.filter((finding) => finding.way === id).length;
  const probed = new Set(result.probed);

  const entries: Entry[] = [...CATALOGUE];
  for (const id of result.probed) {
    if (!entries.some((entry) => entry.id === id)) entries.push({ id, name: '', title: `way ${id}` });
  }
  entries.sort((a, b) => wayNumber(a.id) - wayNumber(b.id) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  return entries.map((entry): Considered => {
    const base = { way: entry.id, name: entry.name, title: entry.title };
    if (probed.has(entry.id)) {
      const count = countOf(entry.id);
      if (count > 0) {
        return {
          ...base,
          standing: 'answered',
          why: `${count} ${count === 1 ? 'finding' : 'findings'} from this way, shown under the verdicts.`,
        };
      }
      const closedFor = entry.closedFor?.(result, context);
      if (closedFor) return { ...base, standing: 'closed', ...closedFor };
      return {
        ...base,
        standing: 'nothing-for-this-file',
        why: entry.silent?.(result, context) ?? ASKED_AND_SILENT,
      };
    }
    if (entry.closed) return { ...base, standing: 'closed', ...entry.closed };
    if (result.container === undefined) {
      return { ...base, standing: 'not-asked', why: 'No way was asked: the file is not a readable picture or video.' };
    }
    return {
      ...base,
      standing: 'not-in-this-build',
      why: entry.absent ? `${NO_MODULE} ${entry.absent}` : NO_MODULE,
    };
  });
}
