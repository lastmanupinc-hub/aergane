// W1, stored original: the platform library keeps the pre-edit original beside the edit.
//
// iOS: "When an asset has been edited, Photos stores multiple versions of the asset: the original version of the
// asset as it was first captured or imported, and the input and output of the most recent edit." (Apple, PhotoKit)
// The original resource therefore precedes every edit the library recorded. W1 returns it.
// Android: the platform's media library keeps one file per item and no pre-edit original. W1 ends there.
// Facts and sources: projects/fishifry/facts (W1).

import { HEAD_LENGTH, detect } from '../../core/signature.ts';
import type { Finding, MediaInput, Operation, PlatformBridge, State, Way } from '../../core/types.ts';
import { decodeBase64 } from './base64.ts';
import { ACCESS, CHUNK_BYTES, CODE, MAX_OUTPUT_BYTES, METHOD } from './protocol.ts';
import type { Access, Adjustment, Description, Exported, LibraryResource, Picked } from './protocol.ts';

export { CHUNK_BYTES, CODE, MAX_OUTPUT_BYTES, METHOD } from './protocol.ts';
export type { Access, Adjustment, Description, Exported, LibraryResource, Picked } from './protocol.ts';

const ID = 'W1';
const OPERATIONS: readonly Operation[] = ['unfilter', 'un-ai'];

const STEP: Record<Operation, string> = { unfilter: 'filter', 'un-ai': 'AI step' };

// ---------- reading what the device side answers ----------

function record(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null) throw new Error(`the device side answered ${what} with no object`);
  return value as Record<string, unknown>;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function readDescription(value: unknown): Description {
  const r = record(value, METHOD.describe);
  const access = ACCESS.find((a) => a === r.access);
  if (access === undefined) throw new Error(`the device side reported an unknown library access "${String(r.access)}"`);
  const mediaType = r.mediaType === 'image' || r.mediaType === 'video' || r.mediaType === 'audio' ? r.mediaType : 'unknown';
  const resources: LibraryResource[] = [];
  if (Array.isArray(r.resources)) {
    for (const item of r.resources) {
      const one = record(item, 'a resource');
      if (typeof one.type !== 'string' || one.type.length === 0) throw new Error('a library resource has no type');
      resources.push({ type: one.type, mime: text(one.mime), name: text(one.name) });
    }
  }
  return { access, found: r.found === true, mediaType, hasAdjustments: r.hasAdjustments === true, resources };
}

function readExported(value: unknown): Exported {
  const r = record(value, METHOD.export);
  if (r.tooLarge === true) return { tooLarge: true };
  if (typeof r.token !== 'string' || r.token.length === 0) throw new Error('the device side exported the original without a handle');
  if (typeof r.size !== 'number' || !Number.isSafeInteger(r.size) || r.size < 0) {
    throw new Error('the device side exported the original without a size');
  }
  return { tooLarge: false, token: r.token, size: r.size, mime: text(r.mime), name: text(r.name) };
}

function codeOf(error: unknown): string {
  if (typeof error === 'object' && error !== null) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string') return code;
  }
  return '';
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function readAll(bridge: PlatformBridge, token: string, size: number): Promise<Uint8Array> {
  const bytes = new Uint8Array(size);
  let offset = 0;
  while (offset < size) {
    const length = Math.min(CHUNK_BYTES, size - offset);
    const answer = record(await bridge.call<unknown>(METHOD.read, { token, offset, length }), METHOD.read);
    if (typeof answer.data !== 'string') throw new Error('the device side returned a range without data');
    const chunk = decodeBase64(answer.data);
    if (chunk.length === 0 || chunk.length > length) {
      throw new Error(`the device side returned ${chunk.length} bytes for a range of ${length} at ${offset}`);
    }
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

async function sameBytes(input: MediaInput, bytes: Uint8Array): Promise<boolean> {
  if (input.size !== bytes.length) return false;
  for (let offset = 0; offset < bytes.length; offset += CHUNK_BYTES) {
    const part = await input.read(offset, Math.min(CHUNK_BYTES, bytes.length - offset));
    if (part.length !== Math.min(CHUNK_BYTES, bytes.length - offset)) return false;
    for (let i = 0; i < part.length; i += 1) {
      if (part[i] !== bytes[offset + i]) return false;
    }
  }
  return true;
}

// ---------- findings ----------

function both(state: State, condition: (operation: Operation) => string, evidence: string[], requirement?: string): Finding[] {
  return OPERATIONS.map((operation) => {
    const finding: Finding = { way: ID, operation, state, condition: condition(operation), evidence: [...evidence] };
    if (requirement !== undefined) finding.requirement = requirement;
    return finding;
  });
}

function unsettled(condition: string, evidence: string[], requirement: string): Finding[] {
  return both('NO_DETERMINISTIC_OUTCOME', () => condition, evidence, requirement);
}

function resourceLine(resources: readonly LibraryResource[]): string {
  if (resources.length === 0) return 'resources kept for this item: none reported';
  const parts = resources.map((r) => {
    const detail = [r.mime, r.name].filter((s) => s.length > 0).join(', ');
    return detail.length > 0 ? `${r.type} (${detail})` : r.type;
  });
  return `resources kept for this item: ${parts.join('; ')}`;
}

const ACCESS_REQUIREMENT: Record<Exclude<Access, 'authorized' | 'limited'>, string> = {
  notDetermined:
    'Permission for fishifry to read the photo library, which is where iOS keeps the original. ' +
    'The person using this device gives it when fishifry asks.',
  denied:
    'Permission for fishifry to read the photo library, which is where iOS keeps the original. ' +
    'The person using this device gives it in Settings, Privacy & Security, Photos.',
  restricted:
    'Permission for fishifry to read the photo library. On this device the person using it cannot give it; ' +
    'whoever manages the device (Screen Time or a device management profile) holds that.',
};

async function probeIos(input: MediaInput, bridge: PlatformBridge): Promise<Finding[]> {
  if (input.ref === undefined || input.ref.length === 0) {
    return unsettled(
      'This file did not come with a photo library identifier, so there is no library item to ask for its original.',
      ['platform: iOS', 'library reference: none'],
      'The same item picked through fishifry\'s library picker, which carries the identifier. The person using this device does that.',
    );
  }
  const ref = input.ref;

  let description: Description;
  try {
    description = readDescription(await bridge.call<unknown>(METHOD.describe, { ref }));
  } catch (error) {
    return unsettled(
      `The photo library could not be asked about this item: ${messageOf(error)}.`,
      ['platform: iOS'],
      'A library that answers. If the message names a missing method, this build of fishifry lacks its library plugin; that is a defect in fishifry, not a property of the file.',
    );
  }

  const base = ['platform: iOS, Photos library', `library access: ${description.access}`];

  if (description.access !== 'authorized' && description.access !== 'limited') {
    return unsettled(
      'iOS keeps an edited item\'s original in the photo library, and fishifry is not allowed to read the library.',
      base,
      ACCESS_REQUIREMENT[description.access],
    );
  }
  if (!description.found) {
    return unsettled(
      description.access === 'limited'
        ? 'fishifry may read only the photos selected for it, and this item is not among them.'
        : 'The photo library returned no item for this identifier.',
      base,
      description.access === 'limited'
        ? 'This item added to the photos fishifry may read, or full access. The person using this device chooses that in Settings, Privacy & Security, Photos.'
        : 'The item still present in this device\'s library. If it was deleted, the original went with it; a backup holds it if one exists.',
    );
  }

  const types = new Set(description.resources.map((r) => r.type));
  const kept = resourceLine(description.resources);
  const edited = description.hasAdjustments || types.has('adjustmentData');
  const item = `item: ${description.mediaType}; the library records an edit: ${edited ? 'yes' : 'no'}`;

  if (!edited) {
    return unsettled(
      'The photo library records no edit for this item, so what it holds is already the item as it was captured or imported. ' +
        'The library does not record what was done to it before that.',
      [...base, item, kept],
      'The file as it was before it entered this library, or a record inside the file of what was done to it. ' +
        'Whoever made or sent it holds the first; the other ways read the second.',
    );
  }

  const originalType = description.mediaType === 'video' ? 'video' : 'photo';
  if (description.mediaType !== 'image' && description.mediaType !== 'video') {
    return unsettled(
      'The library item is neither a picture nor a video.',
      [...base, item, kept],
      'A picture or video item of the photo library.',
    );
  }
  if (!types.has(originalType)) {
    return unsettled(
      `The library records an edit for this item but lists no "${originalType}" resource, which is where the original would be.`,
      [...base, item, kept],
      'The original resource in this library. If the library is synced, the device or account where the item was first added holds it.',
    );
  }

  let exported: Exported;
  try {
    exported = readExported(
      await bridge.call<unknown>(METHOD.export, { ref, type: originalType, maxBytes: MAX_OUTPUT_BYTES, allowNetwork: false }),
    );
  } catch (error) {
    if (codeOf(error) === CODE.networkRequired) {
      return unsettled(
        'The library keeps this item\'s original, but its bytes are in iCloud and not on this device.',
        [...base, item, kept],
        'The original downloaded to this device. The person using it allows that: let fishifry ask Photos to download it, ' +
          'or turn on Download and Keep Originals in Settings, Photos.',
      );
    }
    return unsettled(
      `The library keeps this item's original, but reading it failed: ${messageOf(error)}.`,
      [...base, item, kept],
      'The original readable on this device. If it cannot be read here, the device or account where the item was first added holds it.',
    );
  }

  let author = 'who wrote the most recent edit: not read';
  try {
    const a = record(await bridge.call<unknown>(METHOD.adjustment, { ref }), METHOD.adjustment) as Partial<Adjustment>;
    if (typeof a.formatIdentifier === 'string' && a.formatIdentifier.length > 0) {
      author = `most recent edit written by: ${a.formatIdentifier}, format version ${text(a.formatVersion) || 'not stated'}`;
    }
  } catch {
    // The author record is evidence only; the original stands without it.
  }

  const scope =
    'the library\'s documented record names who wrote an edit, not what kind it was, and says nothing of what was done before the item entered the library';
  const extras: string[] = [];
  if (types.has('pairedVideo')) extras.push('this is a Live Photo; the original of its video half is also kept (resource pairedVideo)');
  if (types.has('alternatePhoto')) extras.push('another form of the same capture is also kept (resource alternatePhoto)');

  const condition = (operation: Operation) =>
    'The photo library kept this item\'s original beside its edited version. The original is the item as it was first ' +
    `captured or imported, so it precedes every edit the library recorded, and with them any ${STEP[operation]} among those edits.`;

  if (exported.tooLarge) {
    // The original stays on the device side; the finding carries the call that saves it (F-0009, Finding.deviceOutput).
    const held = {
      method: METHOD.share,
      args: { ref, type: originalType, allowNetwork: false },
      mime: description.resources.find((r) => r.type === originalType)?.mime || 'application/octet-stream',
      note:
        `The original as the Photos library stored it (resource "${originalType}"), saved by the device itself. ` +
        'Edits made in the library are absent from it. Anything done before it entered the library is still in it.',
    };
    return both(
      'DETERMINISTIC_COMPLIANCE',
      (operation) =>
        `${condition(operation)} It is larger than fishifry hands over in memory (${MAX_OUTPUT_BYTES} bytes), so the device saves it directly.`,
      [...base, item, kept, author, ...extras, `original: resource "${originalType}", more than ${MAX_OUTPUT_BYTES} bytes`, `to save it: ${METHOD.share}`, scope],
    ).map((finding) => ({ ...finding, deviceOutput: { ...held, args: { ...held.args } } }));
  }

  let bytes: Uint8Array;
  try {
    bytes = await readAll(bridge, exported.token, exported.size);
  } catch (error) {
    await bridge.call<unknown>(METHOD.release, { token: exported.token }).catch(() => undefined);
    return unsettled(
      `The library keeps this item's original, but copying it out failed: ${messageOf(error)}.`,
      [...base, item, kept],
      'A complete copy of the original. Trying again may be enough; otherwise this is a defect in fishifry, not a property of the file.',
    );
  }
  await bridge.call<unknown>(METHOD.release, { token: exported.token }).catch(() => undefined);

  const detection = detect(bytes.subarray(0, HEAD_LENGTH));
  const mime = detection.ok ? detection.container.mime : exported.mime.length > 0 ? exported.mime : 'application/octet-stream';
  const identical = await sameBytes(input, bytes);
  const evidence = [
    ...base,
    item,
    kept,
    author,
    ...extras,
    `returned: resource "${originalType}", ${bytes.length} bytes, ${mime}`,
    identical ? 'the picked file and the original are byte-identical' : 'the picked file and the original differ',
    scope,
  ];
  const note =
    `The original as the Photos library stored it (resource "${originalType}"). Edits made in the library are absent from it. ` +
    'Anything done before it entered the library is still in it.';

  return OPERATIONS.map((operation) => ({
    way: ID,
    operation,
    state: 'DETERMINISTIC_COMPLIANCE' as const,
    condition: condition(operation),
    evidence: [...evidence],
    output: { bytes, mime, note },
  }));
}

function probeAndroid(): Finding[] {
  return unsettled(
    'Android\'s media library keeps one file per item. An edit overwrites that file or is saved as a separate item, ' +
      'and the library records no pre-edit original that an app can read.',
    [
      'platform: Android, MediaStore',
      'MediaStore.MediaColumns has no column for a pre-edit original or an edit history',
      'ORIGINAL_DOCUMENT_ID "links a resource to its original source" by identifier only; no column says which save of that source this item came from',
      'in MediaStore, "original" means unredacted or untranscoded bytes of the same file, not an earlier version',
    ],
    'The original file, if the app that made the edit kept one. That app or the person\'s own backup holds it; ' +
      'the Android library does not.',
  );
}

function probeWeb(): Finding[] {
  return unsettled(
    'This is fishifry running as a web page; it cannot ask a device photo library whether it kept an original.',
    ['platform: none (no device bridge)'],
    'The same item opened in fishifry on the iPhone or iPad whose Photos library holds it: iOS keeps an edited item\'s original there. ' +
      'The person who owns that library holds it.',
  );
}

export const way: Way = {
  id: ID,
  async probe(input: MediaInput): Promise<Finding[]> {
    const bridge = input.platform;
    if (bridge === undefined) return probeWeb();
    if (bridge.platform === 'android') return probeAndroid();
    return probeIos(input, bridge);
  },
};

// ---------- for the UI ----------

/** The same bridge, with the person's consent to let Photos download an original from iCloud. */
export function withNetwork(bridge: PlatformBridge): PlatformBridge {
  return {
    platform: bridge.platform,
    call<T>(method: string, args?: Record<string, unknown>): Promise<T> {
      if (method === METHOD.export || method === METHOD.share) return bridge.call<T>(method, { ...args, allowNetwork: true });
      return bridge.call<T>(method, args);
    },
  };
}

/** A MediaInput over an item picked with METHOD.pick: its current file, read in ranges, with the library reference. */
export function libraryInput(bridge: PlatformBridge, picked: Picked): MediaInput {
  const input: MediaInput = {
    name: picked.name,
    size: picked.size,
    async read(offset: number, length: number): Promise<Uint8Array> {
      const start = Math.min(Math.max(0, Math.floor(offset)), picked.size);
      const end = Math.min(picked.size, start + Math.max(0, Math.floor(length)));
      const parts: Uint8Array[] = [];
      let at = start;
      while (at < end) {
        const want = Math.min(CHUNK_BYTES, end - at);
        const answer = record(await bridge.call<unknown>(METHOD.read, { token: picked.token, offset: at, length: want }), METHOD.read);
        const chunk = typeof answer.data === 'string' ? decodeBase64(answer.data) : new Uint8Array(0);
        if (chunk.length === 0 || chunk.length > want) break;
        parts.push(chunk);
        at += chunk.length;
      }
      const out = new Uint8Array(at - start);
      let o = 0;
      for (const part of parts) {
        out.set(part, o);
        o += part.length;
      }
      return out;
    },
    platform: bridge,
  };
  if (picked.ref !== null && picked.ref.length > 0) input.ref = picked.ref;
  return input;
}

/** Opens the system picker. Null when the person cancels. */
export async function pickFromLibrary(bridge: PlatformBridge): Promise<MediaInput | null> {
  const r = record(await bridge.call<unknown>(METHOD.pick, {}), METHOD.pick);
  if (r.cancelled === true) return null;
  if (typeof r.token !== 'string' || typeof r.size !== 'number' || !Number.isSafeInteger(r.size) || r.size < 0) {
    throw new Error('the device side returned a picked item without a handle or size');
  }
  return libraryInput(bridge, {
    ref: typeof r.ref === 'string' ? r.ref : null,
    token: r.token,
    size: r.size,
    name: text(r.name) || 'picked',
    mime: text(r.mime),
  });
}
