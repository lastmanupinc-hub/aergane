// Pairing by name, and nothing else. Pure functions over file names in one folder: the same names always give
// the same groups. No bytes are read here and nothing is inferred from content.

import type { LayoutId, MediaKind, Role } from './layouts.ts';

const PICTURE_EXTENSIONS: ReadonlySet<string> = new Set([
  'jpg', 'jpeg', 'png', 'gif', 'webp', 'tif', 'tiff', 'dng', 'heic', 'heif', 'avif',
]);
const VIDEO_EXTENSIONS: ReadonlySet<string> = new Set(['mp4', 'mov', 'm4v', 'webm', 'mkv', '3gp']);

/** The suffix Google Photos puts on an edited copy in a Takeout export, as third parties report it (English accounts). */
const EDITED = '-edited';

export interface NameParts {
  /** The name without its last extension, case kept. */
  stem: string;
  /** The last extension, lower case, without the dot; empty when there is none. */
  ext: string;
}

export function splitName(name: string): NameParts {
  const dot = name.lastIndexOf('.');
  if (dot <= 0) return { stem: name, ext: '' };
  return { stem: name.slice(0, dot), ext: name.slice(dot + 1).toLowerCase() };
}

/** By extension only. Whether the bytes are that is decided by the container signature, elsewhere. */
export function kindOf(name: string): MediaKind | undefined {
  const { ext } = splitName(name);
  if (PICTURE_EXTENSIONS.has(ext)) return 'picture';
  if (VIDEO_EXTENSIONS.has(ext)) return 'video';
  return undefined;
}

/** '/' separators, no leading './' or '/'. */
export function normalisePath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^(\.\/)+/, '').replace(/^\/+/, '');
}

export function splitPath(path: string): { dir: string; name: string } {
  const slash = path.lastIndexOf('/');
  if (slash < 0) return { dir: '', name: path };
  return { dir: path.slice(0, slash), name: path.slice(slash + 1) };
}

export interface Group {
  layout: LayoutId;
  /** The part the naming gives the picked file. */
  role: Role;
  /** The picked file's kind, by its extension. */
  kind: MediaKind;
  /** The name the earlier file would have, in words, for when it is not among the files. */
  expected: string;
  /** File names in the same folder by the part the naming gives them, sorted; the picked file is in its own list. */
  earlier: string[];
  later: string[];
  layer: string[];
  sidecars: string[];
}

function sorted(names: Iterable<string>): string[] {
  return [...new Set(names)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function lowerStem(name: string): string {
  return splitName(name).stem.toLowerCase();
}

function takeoutGroup(selfName: string, base: string, role: Role, kind: MediaKind, names: readonly string[]): Group | undefined {
  const media = names.filter((n) => kindOf(n) !== undefined);
  const later = media.filter((n) => lowerStem(n) === base + EDITED);
  const earlier = media.filter((n) => lowerStem(n) === base);
  if (role === 'earlier' && later.length === 0) return undefined;
  const sidecar = new RegExp(`^${escapeRegExp(base)}\\.[a-z0-9]+(\\.supplemental-metadata)?\\.json$`);
  const sidecars = names.filter((n) => sidecar.test(n.toLowerCase()));
  const { stem } = splitName(selfName);
  const shown = role === 'later' ? stem.slice(0, stem.length - EDITED.length) : stem;
  return {
    layout: 'google-takeout',
    role,
    kind,
    expected: `${shown}.<extension>`,
    earlier: sorted(earlier),
    later: sorted(later),
    layer: [],
    sidecars: sorted(sidecars),
  };
}

function takeout(selfName: string, names: readonly string[]): Group[] {
  const kind = kindOf(selfName);
  if (kind === undefined) return [];
  const stem = lowerStem(selfName);
  const groups: Group[] = [];
  if (stem.endsWith(EDITED) && stem.length > EDITED.length) {
    const asLater = takeoutGroup(selfName, stem.slice(0, stem.length - EDITED.length), 'later', kind, names);
    if (asLater !== undefined) groups.push(asLater);
  }
  const asEarlier = takeoutGroup(selfName, stem, 'earlier', kind, names);
  if (asEarlier !== undefined) groups.push(asEarlier);
  return groups;
}

function appleDevice(selfName: string, names: readonly string[]): Group[] {
  const kind = kindOf(selfName);
  if (kind === undefined) return [];
  const match = /^img_(e?)(\d{4,})$/.exec(lowerStem(selfName));
  if (match === null) return [];
  const digits = match[2] as string;
  const role: Role = match[1] === 'e' ? 'later' : 'earlier';
  const media = names.filter((n) => kindOf(n) !== undefined);
  const later = media.filter((n) => lowerStem(n) === `img_e${digits}`);
  const earlier = media.filter((n) => lowerStem(n) === `img_${digits}`);
  const sidecars = names.filter((n) => {
    const lower = n.toLowerCase();
    return lower === `img_${digits}.aae` || lower === `img_o${digits}.aae`;
  });
  if (role === 'earlier' && later.length === 0 && sidecars.length === 0) return [];
  return [
    {
      layout: 'apple-device',
      role,
      kind,
      expected: `IMG_${digits}.<extension>`,
      earlier: sorted(earlier),
      later: sorted(later),
      layer: [],
      sidecars: sorted(sidecars),
    },
  ];
}

function snapchatMemories(selfName: string, names: readonly string[]): Group[] {
  const kind = kindOf(selfName);
  if (kind === undefined) return [];
  const match = /^(.+)-(main|overlay)$/.exec(lowerStem(selfName));
  if (match === null) return [];
  const prefix = match[1] as string;
  const part = match[2] as string;
  const mains = names.filter((n) => kindOf(n) !== undefined && lowerStem(n) === `${prefix}-main`);
  const layers = names.filter((n) => kindOf(n) === 'picture' && lowerStem(n) === `${prefix}-overlay`);
  if (part === 'main' && layers.length === 0) return [];
  if (part === 'overlay' && (kind !== 'picture' || mains.length === 0)) return [];
  const { stem } = splitName(selfName);
  const shown = stem.slice(0, stem.length - part.length);
  return [
    {
      layout: 'snapchat-memories',
      role: part === 'main' ? 'earlier' : 'layer',
      kind,
      expected: `${shown}main.<extension>`,
      earlier: sorted(mains),
      later: [],
      layer: sorted(layers),
      sidecars: [],
    },
  ];
}

/**
 * The groups the picked file belongs to by its name and the names beside it, in layout order.
 * Empty when no known export naming applies.
 */
export function groupsFor(selfName: string, folderNames: readonly string[]): Group[] {
  const names = sorted([selfName, ...folderNames]);
  return [...takeout(selfName, names), ...appleDevice(selfName, names), ...snapchatMemories(selfName, names)];
}

export type Partner =
  | { found: 'one'; name: string }
  | { found: 'none' }
  | { found: 'several'; names: string[] };

/**
 * The one file among `candidates` that pairs with the picked file: the only one of the same kind, or among
 * several of the same kind the only one with the same extension. Otherwise none, or several.
 */
export function partnerOf(selfName: string, candidates: readonly string[]): Partner {
  const kind = kindOf(selfName);
  const sameKind = sorted(candidates.filter((n) => n !== selfName && kindOf(n) === kind));
  if (sameKind.length === 0) return { found: 'none' };
  if (sameKind.length === 1) return { found: 'one', name: sameKind[0] as string };
  const ext = splitName(selfName).ext;
  const sameExt = sameKind.filter((n) => splitName(n).ext === ext);
  if (sameExt.length === 1) return { found: 'one', name: sameExt[0] as string };
  return { found: 'several', names: sameKind };
}
