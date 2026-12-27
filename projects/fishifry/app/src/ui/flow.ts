// The parts of the screen's flows that need no screen: answering a set of files one after another, what is kept
// of each answer, the follow-up a library pick may offer, and the handles a device pick leaves behind.

import type { Finding, GateResult, MediaInput, Operation, PlatformBridge, State, Verdict } from '../core/types.ts';
import { messageOf } from '../platform/write.ts';
import { METHOD as W1_METHOD } from '../ways/W1/index.ts';
import { entryFromFile, withExportSet } from '../ways/W6/index.ts';
import type { ExportEntry, PickedFile } from '../ways/W6/index.ts';
import { splitPath } from '../ways/W6/pairing.ts';

export const STATES: readonly State[] = [
  'DETERMINISTIC_COMPLIANCE',
  'DETERMINISTIC_VIOLATION',
  'NO_DETERMINISTIC_OUTCOME',
  'INVALID_INPUT',
];

// ---------- the words for an answer ----------

export const STATE_WORDS: Readonly<Record<State, string>> = {
  DETERMINISTIC_COMPLIANCE: 'Returned',
  DETERMINISTIC_VIOLATION: 'Nothing earlier exists',
  NO_DETERMINISTIC_OUTCOME: 'Cannot be determined',
  INVALID_INPUT: 'Not a picture or video',
};

const NOTHING_TO_UNDO = 'Nothing to undo';

export const TITLES: Readonly<Record<Operation, string>> = { unfilter: 'Unfilter', 'un-ai': 'Un-AI' };

/** True when the finding hands over an earlier file: bytes in memory, or a file the device saves itself. */
export function returnsFile(finding: Finding): boolean {
  return finding.output !== undefined || finding.deviceOutput !== undefined;
}

/**
 * The verdict in two or three plain words. DETERMINISTIC_COMPLIANCE has two meanings in F-0005: an earlier file
 * is returned, or the file's own record proves no such step was applied and the file itself is the answer. The
 * second returns nothing to save, and the words say so.
 */
export function headline(verdict: Verdict): string {
  if (verdict.state === 'DETERMINISTIC_COMPLIANCE' && !verdict.deciding.some(returnsFile)) return NOTHING_TO_UNDO;
  return STATE_WORDS[verdict.state];
}

/** One sentence for the status line, which a screen reader speaks when the answer arrives. */
export function announcement(result: GateResult): string {
  const part = (verdict: Verdict) => `${TITLES[verdict.operation]}: ${headline(verdict).toLowerCase()}.`;
  return `Answer for ${result.name}. ${part(result.unfilter)} ${part(result.unAi)}`;
}

// ---------- a set of files chosen together (an export folder, or several files) ----------

export interface SetItem {
  /** The file's path inside the set, '/' separated. */
  path: string;
  size: number;
  /** A fresh input for the gate: this file, with the files of its own folder attached for W6. */
  input(): MediaInput;
}

/**
 * One item per chosen file, in path order. Each carries only the files of its own folder as its export set (W6
 * pairs inside one folder), so a large export costs each file its folder, not the whole set. Nothing is read here.
 */
export function itemsOfSet(files: readonly PickedFile[], platform?: PlatformBridge): SetItem[] {
  const folders = new Map<string, ExportEntry[]>();
  const listed = files.map((file) => {
    const entry = entryFromFile(file);
    const { dir } = splitPath(entry.path);
    const folder = folders.get(dir);
    if (folder === undefined) folders.set(dir, [entry]);
    else folder.push(entry);
    return { file, entry, dir };
  });
  listed.sort((a, b) => (a.entry.path < b.entry.path ? -1 : a.entry.path > b.entry.path ? 1 : 0));
  return listed.map(({ file, entry, dir }) => ({
    path: entry.path,
    size: entry.size,
    input(): MediaInput {
      const own: MediaInput = { name: file.name, size: entry.size, read: entry.read };
      if (platform !== undefined) own.platform = platform;
      return withExportSet(own, { self: entry.path, entries: folders.get(dir) ?? [entry] });
    },
  }));
}

/** What the screen keeps of one answered file of a set. The outputs themselves are not kept; opening the file asks again. */
export interface Summary {
  index: number;
  path: string;
  size: number;
  /** 'picture, jpeg' when the file is a readable picture or video. */
  container?: string;
  unfilter: State;
  unAi: State;
  /** Ways that returned an earlier file, per operation, in way order. */
  returnedBy: { unfilter: string[]; unAi: string[] };
  /** Set when fishifry itself failed on this file; both states are then NO_DETERMINISTIC_OUTCOME. */
  failure?: string;
}

function returning(findings: readonly Finding[]): string[] {
  return findings.filter(returnsFile).map((finding) => finding.way);
}

export function summarise(index: number, path: string, result: GateResult): Summary {
  const summary: Summary = {
    index,
    path,
    size: result.size,
    unfilter: result.unfilter.state,
    unAi: result.unAi.state,
    returnedBy: { unfilter: returning(result.unfilter.deciding), unAi: returning(result.unAi.deciding) },
  };
  if (result.container) summary.container = `${result.container.kind}, ${result.container.format}`;
  return summary;
}

/** The words for one operation of an answered file of a set: the same words its full answer has as a headline. */
export function summaryWords(summary: Summary, operation: Operation): string {
  const state = operation === 'unfilter' ? summary.unfilter : summary.unAi;
  const returned = operation === 'unfilter' ? summary.returnedBy.unfilter : summary.returnedBy.unAi;
  if (state === 'DETERMINISTIC_COMPLIANCE' && returned.length === 0) return NOTHING_TO_UNDO;
  return STATE_WORDS[state];
}

export interface Tally {
  files: number;
  unfilter: Record<State, number>;
  unAi: Record<State, number>;
  /** Of the DETERMINISTIC_COMPLIANCE answers, those that return no file because the file itself is the answer. */
  unchanged: { unfilter: number; unAi: number };
  /** Files for which at least one way returned an earlier file, for either operation. */
  withReturn: number;
  failures: number;
}

function zero(): Record<State, number> {
  return { DETERMINISTIC_COMPLIANCE: 0, DETERMINISTIC_VIOLATION: 0, NO_DETERMINISTIC_OUTCOME: 0, INVALID_INPUT: 0 };
}

export function tally(summaries: readonly Summary[]): Tally {
  const out: Tally = {
    files: summaries.length,
    unfilter: zero(),
    unAi: zero(),
    unchanged: { unfilter: 0, unAi: 0 },
    withReturn: 0,
    failures: 0,
  };
  for (const summary of summaries) {
    out.unfilter[summary.unfilter] += 1;
    out.unAi[summary.unAi] += 1;
    if (summary.unfilter === 'DETERMINISTIC_COMPLIANCE' && summary.returnedBy.unfilter.length === 0) out.unchanged.unfilter += 1;
    if (summary.unAi === 'DETERMINISTIC_COMPLIANCE' && summary.returnedBy.unAi.length === 0) out.unchanged.unAi += 1;
    if (summary.returnedBy.unfilter.length > 0 || summary.returnedBy.unAi.length > 0) out.withReturn += 1;
    if (summary.failure !== undefined) out.failures += 1;
  }
  return out;
}

/** The tally of a finished or stopped run, in words. */
export function tallyWords(counted: Tally, stopped: boolean, total: number): string {
  const line = (operation: Operation, by: Record<State, number>, unchanged: number) => {
    const parts: string[] = [];
    for (const state of STATES) {
      const count = state === 'DETERMINISTIC_COMPLIANCE' ? by[state] - unchanged : by[state];
      if (count > 0) parts.push(`${count} ${STATE_WORDS[state].toLowerCase()}`);
      if (state === 'DETERMINISTIC_COMPLIANCE' && unchanged > 0) parts.push(`${unchanged} ${NOTHING_TO_UNDO.toLowerCase()}`);
    }
    return `${TITLES[operation]}: ${parts.join(', ')}`;
  };
  const head = stopped
    ? `Stopped after ${counted.files} of ${total} files.`
    : `${counted.files} ${counted.files === 1 ? 'file' : 'files'} answered.`;
  if (counted.files === 0) return head;
  const failed = counted.failures > 0 ? ` fishifry failed on ${counted.failures}.` : '';
  return `${head} ${line('unfilter', counted.unfilter, counted.unchanged.unfilter)}. ${line('un-ai', counted.unAi, counted.unchanged.unAi)}.${failed}`;
}

export interface SetRun {
  /** Answers one file. */
  gate(input: MediaInput): Promise<GateResult>;
  /** Called after each file, in order. */
  each(summary: Summary, done: number, total: number): void;
  /** Lets the screen breathe between two files. */
  pause(): Promise<void>;
  /** True once the person has stopped the run or started another. */
  stopped(): boolean;
}

/**
 * Answers the files of a set one after another. One file is in work at a time and its answer is reduced to a
 * Summary before the next starts, so memory holds one answer however large the set is.
 */
export async function runSet(items: readonly SetItem[], run: SetRun): Promise<{ summaries: Summary[]; stopped: boolean }> {
  const summaries: Summary[] = [];
  for (let index = 0; index < items.length; index += 1) {
    if (run.stopped()) return { summaries, stopped: true };
    const item = items[index] as SetItem;
    let summary: Summary;
    try {
      summary = summarise(index, item.path, await run.gate(item.input()));
    } catch (error) {
      summary = {
        index,
        path: item.path,
        size: item.size,
        unfilter: 'NO_DETERMINISTIC_OUTCOME',
        unAi: 'NO_DETERMINISTIC_OUTCOME',
        returnedBy: { unfilter: [], unAi: [] },
        failure: messageOf(error),
      };
    }
    summaries.push(summary);
    run.each(summary, index + 1, items.length);
    await run.pause();
  }
  return { summaries, stopped: false };
}

// ---------- the photo library (W1, iOS) ----------

export type FollowUp = 'request-access' | 'allow-network';

/**
 * What the screen may offer after a library pick that W1 did not answer with the original. `access` is what the
 * device reports (W1.access). Asking for permission and allowing the iCloud download are the person's to choose;
 * fishifry does neither by itself.
 */
export function libraryFollowUp(access: string | undefined, result: GateResult, networkAllowed: boolean): FollowUp | undefined {
  const w1 = [...result.unfilter.findings, ...result.unAi.findings].filter((finding) => finding.way === 'W1');
  if (w1.length === 0 || w1.some((finding) => finding.state === 'DETERMINISTIC_COMPLIANCE')) return undefined;
  if (access === 'notDetermined') return 'request-access';
  if ((access === 'authorized' || access === 'limited') && !networkAllowed) return 'allow-network';
  return undefined;
}

/**
 * The same bridge, remembering the handle of every item picked through it (W1.pick), so the private copy the
 * device made for reading can be dropped when the answer leaves the screen.
 */
export function rememberingPicks(bridge: PlatformBridge): { bridge: PlatformBridge; release(): Promise<void> } {
  const tokens: string[] = [];
  return {
    bridge: {
      platform: bridge.platform,
      async call<T>(method: string, args?: Record<string, unknown>): Promise<T> {
        const answer = await bridge.call<T>(method, args);
        if (method === W1_METHOD.pick && typeof answer === 'object' && answer !== null) {
          const token = (answer as { token?: unknown }).token;
          if (typeof token === 'string' && token.length > 0) tokens.push(token);
        }
        return answer;
      },
    },
    async release(): Promise<void> {
      for (const token of tokens.splice(0)) {
        await bridge.call<unknown>(W1_METHOD.release, { token }).catch(() => undefined);
      }
    },
  };
}

/** The same input, asked through another bridge (for example one that allows the iCloud download). */
export function throughBridge(input: MediaInput, bridge: PlatformBridge): MediaInput {
  return { ...input, read: input.read.bind(input), platform: bridge };
}
