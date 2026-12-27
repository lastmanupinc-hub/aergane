// The gate. It answers each (file, operation) with exactly one of four states (F-0010).

import * as registry from '../ways/registry.ts';
import { ACCEPTED, HEAD_LENGTH, detect, hex } from './signature.ts';
import { editsFault, methodFault, reversalFault } from './reversal.ts';
import type { Basis, Container, DeviceOutput, Finding, GateResult, MediaInput, Operation, State, Verdict, Way } from './types.ts';

const STATES: readonly State[] = [
  'DETERMINISTIC_COMPLIANCE',
  'DETERMINISTIC_VIOLATION',
  'NO_DETERMINISTIC_OUTCOME',
  'INVALID_INPUT',
];
const OPERATIONS: readonly Operation[] = ['unfilter', 'un-ai'];
/** The order in which successful findings are kept and shown (F-0010): the original itself, then the file's own record, then an estimate. */
export const BASES: readonly Basis[] = ['original', 'record', 'reversal'];

/**
 * How a DETERMINISTIC_COMPLIANCE finding was reached. A finding that states no basis reads as 'original' when it
 * hands over a file, 'record' when it hands over none. Undefined for any other state.
 */
export function basisOf(finding: Finding): Basis | undefined {
  if (finding.state !== 'DETERMINISTIC_COMPLIANCE') return undefined;
  if (finding.basis !== undefined) return finding.basis;
  return finding.output !== undefined || finding.deviceOutput !== undefined ? 'original' : 'record';
}

function isWay(value: unknown): value is Way {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as { id?: unknown; probe?: unknown };
  return typeof candidate.id === 'string' && typeof candidate.probe === 'function';
}

function wayNumber(id: string): number {
  const match = /^W(\d+)$/.exec(id);
  return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
}

/** Puts ways in way order: W1, W2, ... W10; anything else after, by id. Two ways with one id is an error. */
export function orderWays(candidates: Iterable<unknown>): Way[] {
  const ways: Way[] = [];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (!isWay(candidate)) continue;
    if (seen.has(candidate.id)) throw new Error(`way ${candidate.id} is registered twice`);
    seen.add(candidate.id);
    ways.push(candidate);
  }
  return ways.sort((a, b) => wayNumber(a.id) - wayNumber(b.id) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** The ways in src/ways/registry.ts, in way order. */
export function registeredWays(): Way[] {
  return orderWays(Object.values(registry as Record<string, unknown>));
}

// The gate's own answer when no way had a finding (F-0010): no proof in reach, and no method of this build found an
// edit it can reverse. An original is one thing that settles it, not the only one: a reversal needs none. Finding
// nothing is never worded as proof that nothing was done.
const UNSETTLED: Record<Operation, { condition: string; requirement: string }> = {
  unfilter: {
    condition:
      'No way of this build found proof of what this file was before a filter, or a filter in it that it can reverse. ' +
      'That is not proof that no filter was applied.',
    requirement:
      'Either one. The file as it was before any filter: the original kept by the device or app that made this one, ' +
      'or a copy whose own record states its history; whoever took or edited it holds that. ' +
      'Or a method that finds the filter in this file and reverses it, as an estimate: a build of fishifry that has one for this kind of file.',
  },
  'un-ai': {
    condition:
      'No way of this build found proof of what this file was before an AI step, or an AI step in it that it can reverse. ' +
      'That is not proof that no AI was used.',
    requirement:
      'Either one. The file as it was before any AI step: the original kept by the device or app that made this one, ' +
      'or a copy whose own record states its history; whoever took, edited or generated it holds that. ' +
      'Or a method that finds the AI step in this file and reverses it, as an estimate: a build of fishifry that has one for this kind of file.',
  },
};

function checkFinding(way: Way, finding: unknown): Finding {
  if (typeof finding !== 'object' || finding === null) throw new Error('a finding is not an object');
  const f = finding as Partial<Finding>;
  if (f.way !== way.id) throw new Error(`a finding names way ${String(f.way)}`);
  if (!OPERATIONS.includes(f.operation as Operation)) throw new Error(`a finding names operation ${String(f.operation)}`);
  if (!STATES.includes(f.state as State)) throw new Error(`a finding names state ${String(f.state)}`);
  if (typeof f.condition !== 'string' || f.condition.length === 0) throw new Error('a finding has no condition');
  if (!Array.isArray(f.evidence) || f.evidence.some((line) => typeof line !== 'string')) {
    throw new Error('a finding has no evidence list');
  }
  if (f.requirement !== undefined && typeof f.requirement !== 'string') throw new Error('a finding has a requirement that is not text');
  // A deterministic state is a proof, and the finding carries what proves it.
  if ((f.state === 'DETERMINISTIC_COMPLIANCE' || f.state === 'DETERMINISTIC_VIOLATION') && f.evidence.length === 0) {
    throw new Error(`a finding states ${f.state} with no evidence`);
  }
  if (f.output !== undefined) {
    if (f.state !== 'DETERMINISTIC_COMPLIANCE') throw new Error(`a finding returns an output with state ${f.state}`);
    if (!(f.output.bytes instanceof Uint8Array) || typeof f.output.mime !== 'string' || typeof f.output.note !== 'string') {
      throw new Error('a finding returns a malformed output');
    }
  }
  if (f.deviceOutput !== undefined) {
    if (f.state !== 'DETERMINISTIC_COMPLIANCE') throw new Error(`a finding returns a device output with state ${f.state}`);
    if (f.output !== undefined) throw new Error('a finding returns an output both in memory and on the device');
    const held = f.deviceOutput as Partial<DeviceOutput> | null;
    if (
      typeof held !== 'object' || held === null ||
      typeof held.method !== 'string' || held.method.length === 0 ||
      typeof held.args !== 'object' || held.args === null || Array.isArray(held.args) ||
      typeof held.mime !== 'string' || typeof held.note !== 'string'
    ) {
      throw new Error('a finding returns a malformed device output');
    }
  }
  // F-0010: what was found and by what. Edits and a method may come with any state; when they come, they are whole.
  if (f.edits !== undefined) {
    const fault = editsFault(f.edits);
    if (fault) throw new Error(`a finding lists edits, and ${fault}`);
  }
  if (f.method !== undefined) {
    const fault = methodFault(f.method);
    if (fault) throw new Error(`a finding names a method, and ${fault}`);
  }
  if (f.basis !== undefined) {
    if (!BASES.includes(f.basis)) throw new Error(`a finding names basis ${String(f.basis)}`);
    if (f.state !== 'DETERMINISTIC_COMPLIANCE') throw new Error(`a finding states a basis with state ${f.state}`);
    const returns = f.output !== undefined || f.deviceOutput !== undefined;
    if (f.basis === 'original' && !returns) throw new Error("a finding states basis 'original' and returns no file");
    if (f.basis === 'record' && returns) throw new Error("a finding states basis 'record' and returns a file; with a record the chosen file is the answer");
    if (f.basis === 'reversal') {
      // A reversal is an estimate computed from the file alone. It names the edit it reversed and the method that
      // did it, and its file says inside that it is one. Anything less is a failed way, never a return.
      if (f.output === undefined) throw new Error('a finding states a reversal and returns no output in memory');
      if (f.edits === undefined || f.edits.length === 0) throw new Error('a finding states a reversal and names no edit');
      if (f.method === undefined) throw new Error('a finding states a reversal and names no method');
      const fault = reversalFault(f.output, f.method, f.edits);
      if (fault) throw new Error(`a finding states a reversal, and ${fault}`);
    }
  }
  return f as Finding;
}

function settle(operation: Operation, findings: Finding[], container: Container, probed: string[]): Verdict {
  const of = (state: State) => findings.filter((f) => f.state === state);

  const compliant = of('DETERMINISTIC_COMPLIANCE');
  if (compliant.length > 0) {
    // Every successful finding is kept: the original first, then the record, then an estimate; way order within each.
    const rank = (f: Finding) => BASES.indexOf(basisOf(f) as Basis);
    const deciding = compliant
      .map((finding, at) => ({ finding, at }))
      .sort((a, b) => rank(a.finding) - rank(b.finding) || a.at - b.at)
      .map((entry) => entry.finding);
    return { operation, state: 'DETERMINISTIC_COMPLIANCE', deciding, findings };
  }
  const violating = of('DETERMINISTIC_VIOLATION');
  if (violating.length > 0) {
    return { operation, state: 'DETERMINISTIC_VIOLATION', deciding: violating, findings };
  }
  const unreadable = of('INVALID_INPUT');
  if (findings.length > 0 && unreadable.length === findings.length) {
    return { operation, state: 'INVALID_INPUT', deciding: unreadable, findings };
  }
  const unsettled = of('NO_DETERMINISTIC_OUTCOME');
  if (unsettled.length > 0) {
    return { operation, state: 'NO_DETERMINISTIC_OUTCOME', deciding: unsettled, findings };
  }
  const own: Finding = {
    way: 'gate',
    operation,
    state: 'NO_DETERMINISTIC_OUTCOME',
    condition: UNSETTLED[operation].condition,
    evidence: [
      `container: ${container.detail}`,
      probed.length > 0 ? `ways probed, none with a finding: ${probed.join(', ')}` : 'ways registered: none',
    ],
    requirement: UNSETTLED[operation].requirement,
  };
  return { operation, state: 'NO_DETERMINISTIC_OUTCOME', deciding: [own], findings: [...findings, own] };
}

function invalid(operation: Operation, reason: string, head: Uint8Array, unread = false): Verdict {
  const own: Finding = {
    way: 'gate',
    operation,
    state: 'INVALID_INPUT',
    condition: `Not a readable picture or video: ${reason}.`,
    evidence: unread ? ['first bytes: not read'] : head.length > 0 ? [`first bytes: ${hex(head)}`] : ['length: 0 bytes'],
    requirement: unread
      ? 'The same file where this device can read it: copied onto the device, or chosen again. Whoever holds the file does that.'
      : `A picture or video file in one of these containers: ${ACCEPTED}.`,
  };
  return { operation, state: 'INVALID_INPUT', deciding: [own], findings: [own] };
}

/**
 * Answers both operations for one file.
 * COMPLIANCE if any way returns it (every successful finding is kept: basis 'original' first, then 'record', then
 * 'reversal', way order within each); else VIOLATION if any way proves it; else INVALID_INPUT if the container is
 * not a picture or video, or every way that reported could not read it; else NO_DETERMINISTIC_OUTCOME.
 */
export async function gate(input: MediaInput, ways: readonly Way[] = registeredWays()): Promise<GateResult> {
  // A file whose first bytes cannot be read is not a readable picture or video: the gate answers, it never throws.
  let head: Uint8Array;
  let unreadable: string | undefined;
  try {
    const got: unknown = await input.read(0, HEAD_LENGTH);
    if (!(got instanceof Uint8Array)) throw new Error('reading gave no bytes');
    head = got;
  } catch (error) {
    head = new Uint8Array(0);
    unreadable = `the file could not be read (${error instanceof Error ? error.message : String(error)})`;
  }
  const detection = unreadable === undefined ? detect(head) : { ok: false as const, reason: unreadable };
  if (!detection.ok) {
    return {
      name: input.name,
      size: input.size,
      probed: [],
      unfilter: invalid('unfilter', detection.reason, head, unreadable !== undefined),
      unAi: invalid('un-ai', detection.reason, head, unreadable !== undefined),
    };
  }
  const container = detection.container;
  const probing: MediaInput = { ...input, read: input.read.bind(input), container };
  // Pixels are a picture's. A video reaches the ways without them until a frame source exists (F-0010).
  if (container.kind !== 'picture') delete probing.pixels;

  const findings: Finding[] = [];
  const probed: string[] = [];
  for (const way of orderWays(ways)) {
    probed.push(way.id);
    try {
      const returned = await way.probe(probing);
      if (!Array.isArray(returned)) throw new Error('probe did not return a list of findings');
      findings.push(...returned.map((finding) => checkFinding(way, finding)));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      for (const operation of OPERATIONS) {
        findings.push({
          way: way.id,
          operation,
          state: 'NO_DETERMINISTIC_OUTCOME',
          condition: `Way ${way.id} failed while reading the file: ${message}.`,
          evidence: [],
          requirement: `A corrected way ${way.id}. This is a defect in fishifry, not a property of the file.`,
        });
      }
    }
  }

  const forOperation = (operation: Operation) => findings.filter((f) => f.operation === operation);
  return {
    name: input.name,
    size: input.size,
    container,
    probed,
    unfilter: settle('unfilter', forOperation('unfilter'), container, probed),
    unAi: settle('un-ai', forOperation('un-ai'), container, probed),
  };
}
