// Readers for the small records an export keeps beside its media. Each reports what the record says and
// nothing more: none of these records names an edited file or says which file came first.

import type { ExportEntry } from './types.ts';

/** Records larger than this are not read. */
export const RECORD_LIMIT = 1 << 20;

async function text(entry: ExportEntry): Promise<{ ok: true; bytes: Uint8Array; text: string } | { ok: false; reason: string }> {
  if (entry.size > RECORD_LIMIT) {
    return { ok: false, reason: `${entry.size} bytes, larger than ${RECORD_LIMIT}: not read` };
  }
  const bytes = await entry.read(0, entry.size);
  if (bytes.length !== entry.size) {
    return { ok: false, reason: `${bytes.length} of ${entry.size} bytes could be read` };
  }
  const decoded = new TextDecoder('utf-8').decode(bytes);
  return { ok: true, bytes, text: decoded.charCodeAt(0) === 0xfeff ? decoded.slice(1) : decoded };
}

export type TakeoutSidecar =
  | {
      read: true;
      /** True when the record has the shape of a Google Photos item record: a title and a time. */
      photosRecord: boolean;
      title?: string;
      photoTakenTime?: string;
      creationTime?: string;
    }
  | { read: false; reason: string };

function timestamp(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const t = (value as { timestamp?: unknown }).timestamp;
  return typeof t === 'string' || typeof t === 'number' ? String(t) : undefined;
}

/** The JSON file Takeout puts beside a photo or video (`<name>.supplemental-metadata.json`, earlier `<name>.json`). */
export async function readTakeoutSidecar(entry: ExportEntry): Promise<TakeoutSidecar> {
  const loaded = await text(entry);
  if (!loaded.ok) return { read: false, reason: loaded.reason };
  let parsed: unknown;
  try {
    parsed = JSON.parse(loaded.text);
  } catch {
    return { read: false, reason: 'not JSON' };
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { read: false, reason: 'JSON, but not an object' };
  }
  const record = parsed as Record<string, unknown>;
  const title = typeof record['title'] === 'string' ? (record['title'] as string) : undefined;
  const photoTakenTime = timestamp(record['photoTakenTime']);
  const creationTime = timestamp(record['creationTime']);
  const out: TakeoutSidecar = {
    read: true,
    photosRecord: title !== undefined && (photoTakenTime !== undefined || creationTime !== undefined),
  };
  if (title !== undefined) out.title = title;
  if (photoTakenTime !== undefined) out.photoTakenTime = photoTakenTime;
  if (creationTime !== undefined) out.creationTime = creationTime;
  return out;
}

export type AdjustmentRecord =
  | {
      read: true;
      encoding: 'xml';
      /** How many of the adjustment keys were found. */
      keys: number;
      formatIdentifier?: string;
      formatVersion?: string;
      editorBundleId?: string;
      baseVersion?: string;
      timestamp?: string;
    }
  | { read: true; encoding: 'binary' }
  | { read: false; reason: string };

function unescapeXml(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function plistValue(xml: string, key: string): string | undefined {
  const match = new RegExp(`<key>${key}</key>\\s*<(string|integer|real|date)>([^<]*)</\\1>`).exec(xml);
  return match === null ? undefined : unescapeXml((match[2] as string).trim());
}

/** The AAE file an iPhone keeps beside an edited photo: a property list describing an adjustment. It names no file. */
export async function readAdjustmentRecord(entry: ExportEntry): Promise<AdjustmentRecord> {
  const loaded = await text(entry);
  if (!loaded.ok) return { read: false, reason: loaded.reason };
  const b = loaded.bytes;
  const magic = String.fromCharCode(...b.subarray(0, Math.min(8, b.length)));
  if (magic === 'bplist00') return { read: true, encoding: 'binary' };
  if (!/<plist[\s>]/.test(loaded.text)) return { read: false, reason: 'not a property list' };
  const out: AdjustmentRecord = { read: true, encoding: 'xml', keys: 0 };
  const formatIdentifier = plistValue(loaded.text, 'adjustmentFormatIdentifier');
  const formatVersion = plistValue(loaded.text, 'adjustmentFormatVersion');
  const editorBundleId = plistValue(loaded.text, 'adjustmentEditorBundleID');
  const baseVersion = plistValue(loaded.text, 'adjustmentBaseVersion');
  const adjustmentTimestamp = plistValue(loaded.text, 'adjustmentTimestamp');
  if (formatIdentifier !== undefined) { out.formatIdentifier = formatIdentifier; out.keys++; }
  if (formatVersion !== undefined) { out.formatVersion = formatVersion; out.keys++; }
  if (editorBundleId !== undefined) { out.editorBundleId = editorBundleId; out.keys++; }
  if (baseVersion !== undefined) { out.baseVersion = baseVersion; out.keys++; }
  if (adjustmentTimestamp !== undefined) { out.timestamp = adjustmentTimestamp; out.keys++; }
  return out;
}

export type Layer =
  | { read: true; width: number; height: number; colourType: number; alpha: boolean }
  | { read: false; reason: string };

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** The header of a PNG layer: size and whether the colour type carries an alpha channel (4 or 6). */
export async function readLayer(entry: ExportEntry): Promise<Layer> {
  const head = await entry.read(0, 33);
  if (head.length < 26 || PNG_SIGNATURE.some((byte, i) => head[i] !== byte)) {
    return { read: false, reason: 'not a PNG' };
  }
  if (String.fromCharCode(...head.subarray(12, 16)) !== 'IHDR') {
    return { read: false, reason: 'a PNG without a leading IHDR chunk' };
  }
  const u32 = (at: number) =>
    (((head[at] as number) << 24) | ((head[at + 1] as number) << 16) | ((head[at + 2] as number) << 8) | (head[at + 3] as number)) >>> 0;
  const colourType = head[25] as number;
  return { read: true, width: u32(16), height: u32(20), colourType, alpha: colourType === 4 || colourType === 6 };
}
