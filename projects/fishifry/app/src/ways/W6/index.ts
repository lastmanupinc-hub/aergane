// W6, own export: the person's own data export holds an edited copy beside the file it was made from, or
// media beside the layer laid over it.
//
// The way reads only files the person chose (an export folder on the device). It pairs by the export's file
// naming and reports what the small records beside the media say. It returns the earlier file only when the
// layout's record is `stated` (layouts.ts): the platform documents the pairing or the export's own index states
// it. On 2026-12-26 no platform read does, so with the shipped table every answer is NO_DETERMINISTIC_OUTCOME,
// naming what is missing and who holds it. A naming habit is evidence, never proof.

import { HEAD_LENGTH, detect } from '../../core/signature.ts';
import type { Container, Finding, MediaInput, Operation, Way } from '../../core/types.ts';
import { LAYOUTS, type Layout, type LayoutId, type Role } from './layouts.ts';
import { groupsFor, normalisePath, partnerOf, splitPath, type Group } from './pairing.ts';
import { readAdjustmentRecord, readLayer, readTakeoutSidecar } from './records.ts';
import type { ExportEntry, ExportInput, ExportSet, PickedFile } from './types.ts';

export { LAYOUTS } from './layouts.ts';
export type { Layout, LayoutId, Role } from './layouts.ts';
export { groupsFor, partnerOf } from './pairing.ts';
export type { ExportEntry, ExportInput, ExportSet, PickedFile } from './types.ts';

const OPERATIONS: readonly Operation[] = ['unfilter', 'un-ai'];

/** Attaches the files chosen together with `input`. The core types stay as they are. */
export function withExportSet(input: MediaInput, exportSet: ExportSet): MediaInput {
  const extended: ExportInput = { ...input, read: input.read.bind(input), exportSet };
  return extended;
}

function pathOf(file: PickedFile): string {
  const relative = file.webkitRelativePath;
  return normalisePath(relative !== undefined && relative !== '' ? relative : file.name);
}

export function entryFromFile(file: PickedFile): ExportEntry {
  return {
    path: pathOf(file),
    size: file.size,
    async read(offset, length) {
      const start = Math.min(Math.max(0, Math.floor(offset)), file.size);
      const end = Math.min(file.size, start + Math.max(0, Math.floor(length)));
      return new Uint8Array(await file.slice(start, end).arrayBuffer());
    },
  };
}

/** The set for one picked file out of a folder pick (`<input type="file" webkitdirectory multiple>`). */
export function exportSetFor(self: PickedFile, all: readonly PickedFile[]): ExportSet {
  return { self: pathOf(self), entries: all.map(entryFromFile) };
}

type Media =
  | { readable: true; container: Container }
  | { readable: false; reason: string };

async function mediaOf(entry: ExportEntry): Promise<Media> {
  const detection = detect(await entry.read(0, HEAD_LENGTH));
  return detection.ok ? { readable: true, container: detection.container } : { readable: false, reason: detection.reason };
}

function quoted(names: readonly string[]): string {
  return names.map((n) => `"${n}"`).join(', ');
}

async function mediaLine(label: string, path: string, entry: ExportEntry | undefined): Promise<string> {
  if (entry === undefined) return `${label}: ${path}, not among the files chosen`;
  const media = await mediaOf(entry);
  return media.readable
    ? `${label}: ${path}, ${entry.size} bytes, ${media.container.detail}`
    : `${label}: ${path}, ${entry.size} bytes, not a readable picture or video (${media.reason})`;
}

async function sidecarLine(layout: LayoutId, path: string, entry: ExportEntry, earlierNames: readonly string[]): Promise<string> {
  if (layout === 'google-takeout') {
    const record = await readTakeoutSidecar(entry);
    if (!record.read) return `record beside it: ${path}, ${record.reason}`;
    if (!record.photosRecord) return `record beside it: ${path}, JSON without a title and a time: not an item record`;
    const named = record.title !== undefined && earlierNames.includes(record.title) ? 'yes' : 'no';
    const times = [
      record.photoTakenTime !== undefined ? `photoTakenTime ${record.photoTakenTime}` : '',
      record.creationTime !== undefined ? `creationTime ${record.creationTime}` : '',
    ].filter((part) => part !== '');
    return `record beside it: ${path}, title "${record.title}" (the earlier file's name: ${named}); ${times.join('; ')}; it names no edited file`;
  }
  const record = await readAdjustmentRecord(entry);
  if (!record.read) return `adjustment record: ${path}, ${record.reason}`;
  if (record.encoding === 'binary') return `adjustment record: ${path}, a binary property list, not read further; it names no file`;
  if (record.keys === 0) return `adjustment record: ${path}, a property list without adjustment keys`;
  const parts = [
    record.formatIdentifier !== undefined
      ? `format ${record.formatIdentifier}${record.formatVersion !== undefined ? ` ${record.formatVersion}` : ''}`
      : '',
    record.editorBundleId !== undefined ? `editor ${record.editorBundleId}` : '',
    record.baseVersion !== undefined ? `base version ${record.baseVersion}` : '',
    record.timestamp !== undefined ? `made ${record.timestamp}` : '',
  ].filter((part) => part !== '');
  return `adjustment record: ${path}, ${parts.join(', ')}; it names no file`;
}

async function layerLine(path: string, entry: ExportEntry): Promise<string> {
  const layer = await readLayer(entry);
  if (!layer.read) return `named as the layer: ${path}, ${entry.size} bytes, ${layer.reason}`;
  return `named as the layer: ${path}, ${entry.size} bytes, PNG ${layer.width}x${layer.height}, colour type ${layer.colourType} (alpha channel: ${layer.alpha ? 'yes' : 'no'})`;
}

/** The part a file has by the layout's naming, in words. */
function roleWords(shape: Layout['shape'], role: Role): string {
  if (shape === 'layer-pair') return role === 'layer' ? 'a layer laid over the media' : 'the media without its layer';
  return role === 'later' ? 'an edited copy' : 'the file as it was before the edit';
}

function routeText(layout: Layout): string {
  return layout.route === ''
    ? `The pages of ${layout.agency} that were read give no documented way to the earlier file.`
    : `The documented way to the earlier file: ${layout.route}`;
}

function statementNeeded(layout: Layout): string {
  return (
    `${layout.agency}'s own statement of this naming, in its documentation or in the export's own index, ` +
    `or a record in the export that names the file this one was made from. ${layout.agency} holds that.`
  );
}

interface Decision {
  state: Finding['state'];
  condition: (operation: Operation) => string;
  requirement?: string;
  output?: Finding['output'];
}

async function decide(
  layout: Layout,
  group: Group,
  selfName: string,
  path: (name: string) => string,
  folder: ReadonlyMap<string, ExportEntry>,
): Promise<Decision> {
  const follows = `By its name this file follows the naming of ${roleWords(layout.shape, group.role)} in ${layout.export}`;
  const undocumented = layout.record.stated ? '' : ` ${layout.agency} does not document that naming.`;

  if (layout.shape === 'layer-pair') {
    if (group.role === 'layer') {
      const main = group.earlier[0] as string;
      return {
        state: 'NO_DETERMINISTIC_OUTCOME',
        condition: () =>
          `${follows}. It was laid over ${quoted(group.earlier)}; by that naming it is not itself media that a filter ` +
          `or an AI step was applied to.${undocumented}`,
        requirement: `Choose the media this layer was laid over: "${path(main)}".`,
      };
    }
    return {
      state: 'NO_DETERMINISTIC_OUTCOME',
      condition: () =>
        `${follows}: the layer is kept beside it (${quoted(group.layer)}).${undocumented} ` +
        'Nothing in the export records whether a lens, a filter or an AI step was applied before the media was saved.',
      requirement:
        `${layout.agency}'s own statement of what the "main" and "overlay" files hold, and a record of what the camera ` +
        `applied before saving. ${layout.agency} holds both.`,
    };
  }

  if (group.role === 'earlier') {
    const others = group.later.filter((n) => n !== selfName);
    const beside = others.length > 0
      ? `the edited copy is kept beside it (${quoted(others)})`
      : `an adjustment record is kept beside it (${quoted(group.sidecars)}) and the edited copy is not among the files chosen`;
    return {
      state: 'NO_DETERMINISTIC_OUTCOME',
      condition: () =>
        `${follows}: ${beside}.${undocumented} ` +
        'Nothing in the export records what was done to this file before it was added to the library.',
      requirement:
        'The record of this file\'s history before it was added to the library: the device or app that made it holds that.' +
        (layout.record.stated ? '' : ` Also ${statementNeeded(layout)}`),
    };
  }

  // An edited copy: look for the one file it was made from.
  const aiNote = (operation: Operation) =>
    operation === 'un-ai' ? ' Nothing in the export says whether the edit was an AI step.' : '';
  const partner = partnerOf(selfName, group.earlier);
  if (partner.found === 'none') {
    return {
      state: 'NO_DETERMINISTIC_OUTCOME',
      condition: (operation) =>
        `${follows}, but the file it would have been made from ("${group.expected}") is not among the files chosen.${undocumented}${aiNote(operation)}`,
      requirement:
        `The file "${group.expected}" from the same export folder: choose the whole folder. ` +
        `If the export does not hold it: ${routeText(layout)}`,
    };
  }
  if (partner.found === 'several') {
    return {
      state: 'NO_DETERMINISTIC_OUTCOME',
      condition: (operation) =>
        `${follows}, and more than one file here has the name of the file it was made from (${quoted(partner.names)}); ` +
        `nothing states which.${undocumented}${aiNote(operation)}`,
      requirement: `${statementNeeded(layout)} ${routeText(layout)}`,
    };
  }
  const entry = folder.get(partner.name) as ExportEntry;
  const media = await mediaOf(entry);
  if (!media.readable) {
    return {
      state: 'NO_DETERMINISTIC_OUTCOME',
      condition: (operation) =>
        `${follows}, but the file its name points to ("${partner.name}") is not a readable picture or video.${undocumented}${aiNote(operation)}`,
      requirement: `A readable copy of "${partner.name}" from the export. ${routeText(layout)}`,
    };
  }
  if (!layout.record.stated) {
    return {
      state: 'NO_DETERMINISTIC_OUTCOME',
      condition: (operation) =>
        `${follows}, beside "${partner.name}".${undocumented} Nothing in the export states that this file was made ` +
        `from that one, so the names alone do not prove which came first.${aiNote(operation)}`,
      requirement: `${statementNeeded(layout)} ${routeText(layout)}`,
    };
  }
  const bytes = await entry.read(0, entry.size);
  if (bytes.length !== entry.size) {
    return {
      state: 'NO_DETERMINISTIC_OUTCOME',
      condition: (operation) =>
        `${follows}, but only ${bytes.length} of the ${entry.size} bytes of "${partner.name}" could be read.${aiNote(operation)}`,
      requirement: `A complete copy of "${partner.name}" from the export.`,
    };
  }
  return {
    state: 'DETERMINISTIC_COMPLIANCE',
    condition: (operation) =>
      `The export records "${partner.name}" as the file this edited copy was made from; it is returned as the export holds it.` +
      (operation === 'un-ai' ? ' It precedes every change made in that library, an AI step included.' : ''),
    output: {
      bytes,
      mime: media.container.mime,
      note: `the file as it was before the edit, from ${path(partner.name)}`,
    },
  };
}

async function describe(
  layout: Layout,
  group: Group,
  dir: string,
  selfName: string,
  folder: ReadonlyMap<string, ExportEntry>,
): Promise<Finding[]> {
  const path = (name: string) => (dir === '' ? name : `${dir}/${name}`);
  const evidence: string[] = [
    `export layout, by naming: ${layout.export}: ${layout.pattern}`,
    `this file: ${path(selfName)}, by that naming ${roleWords(layout.shape, group.role)}`,
  ];
  for (const name of group.earlier) {
    if (name !== selfName) evidence.push(await mediaLine('named as the earlier file', path(name), folder.get(name)));
  }
  for (const name of group.later) {
    if (name !== selfName) evidence.push(await mediaLine('named as the edited copy', path(name), folder.get(name)));
  }
  for (const name of group.layer) {
    const entry = folder.get(name);
    if (name !== selfName && entry !== undefined) evidence.push(await layerLine(path(name), entry));
  }
  for (const name of group.sidecars) {
    const entry = folder.get(name);
    if (entry !== undefined) evidence.push(await sidecarLine(layout.id, path(name), entry, group.earlier));
  }
  evidence.push(`the naming is known from: ${layout.record.basis}`);
  evidence.push(`stated by ${layout.agency} or by the export itself: ${layout.record.stated ? 'yes' : 'no'}`);

  const decision = await decide(layout, group, selfName, path, folder);
  return OPERATIONS.map((operation) => {
    const finding: Finding = {
      way: 'W6',
      operation,
      state: decision.state,
      condition: decision.condition(operation),
      evidence: [...evidence],
    };
    if (decision.requirement !== undefined) finding.requirement = decision.requirement;
    if (decision.output !== undefined) finding.output = decision.output;
    return finding;
  });
}

/** The way over a given layout table. The shipped way uses LAYOUTS; a test may pass a table with a record stated. */
export function createWay(layouts: Readonly<Record<LayoutId, Layout>> = LAYOUTS): Way {
  return {
    id: 'W6',
    async probe(input: MediaInput): Promise<Finding[]> {
      const exportSet = (input as ExportInput).exportSet;
      if (exportSet === undefined) return [];
      const { dir, name: selfName } = splitPath(normalisePath(exportSet.self));
      const folder = new Map<string, ExportEntry>();
      for (const entry of exportSet.entries) {
        const at = splitPath(normalisePath(entry.path));
        if (at.dir === dir && !folder.has(at.name)) folder.set(at.name, entry);
      }
      const findings: Finding[] = [];
      for (const group of groupsFor(selfName, [...folder.keys()])) {
        findings.push(...(await describe(layouts[group.layout], group, dir, selfName, folder)));
      }
      return findings;
    },
  };
}

export const way: Way = createWay();
