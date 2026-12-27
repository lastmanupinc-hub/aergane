// ISO base media file format reader for way W2: the item structure of a HEIF or AVIF picture, and the track
// structure of an MP4 or QuickTime video. It reports structure only. The text of ISO/IEC 14496-12 and
// 23008-12 was not readable on the day this was written, so nothing here is turned into a claim about history.

import { Reader, ascii, u16, u32, u64 } from './bytes.ts';

interface Box {
  type: string;
  /** Offset of the box's content (after its header) and the content's length. */
  at: number;
  length: number;
}

const META_LIMIT = 16 * 1024 * 1024;

async function topLevel(reader: Reader): Promise<Box[]> {
  const boxes: Box[] = [];
  let pos = 0;
  for (let guard = 0; guard < 4096 && pos + 8 <= reader.size; guard++) {
    const head = await reader.bytes(pos, 16);
    if (head.length < 8) break;
    let size = u32(head, 0);
    let header = 8;
    if (size === 1) {
      if (head.length < 16) break;
      size = u64(head, 8);
      header = 16;
    } else if (size === 0) {
      size = reader.size - pos;
    }
    if (size < header || pos + size > reader.size) break;
    boxes.push({ type: ascii(head, 4, 4), at: pos + header, length: size - header });
    pos += size;
  }
  return boxes;
}

function children(buffer: Uint8Array, from: number, to: number): Box[] {
  const boxes: Box[] = [];
  let pos = from;
  while (pos + 8 <= to) {
    let size = u32(buffer, pos);
    let header = 8;
    if (size === 1) {
      if (pos + 16 > to) break;
      size = u64(buffer, pos + 8);
      header = 16;
    } else if (size === 0) {
      size = to - pos;
    }
    if (size < header || pos + size > to) break;
    boxes.push({ type: ascii(buffer, pos + 4, 4), at: pos + header, length: size - header });
    pos += size;
  }
  return boxes;
}

function tally(values: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.keys()].sort().map((k) => `${k} x${counts.get(k)}`).join(', ');
}

export interface HeifStructure {
  /** Evidence lines, or one line that says why the structure could not be read. */
  lines: string[];
  primaryType?: string;
  /** How many stored items the primary item is derived from ('dimg' references from it). */
  derivedFrom: number;
  /** 'base' references from the primary item. */
  baseOf: number;
}

/** The item structure of a HEIF/AVIF file: primary item, item types, item references. */
export async function heifStructure(reader: Reader): Promise<HeifStructure> {
  const none = (line: string): HeifStructure => ({ lines: [line], derivedFrom: 0, baseOf: 0 });
  const meta = (await topLevel(reader)).find((b) => b.type === 'meta');
  if (!meta) return none('HEIF: no meta box found at the top level');
  if (meta.length > META_LIMIT) return none('HEIF: the meta box is larger than this reader accepts');
  const buffer = await reader.input.read(meta.at, meta.length);
  const inner = children(buffer, 4, buffer.length);

  let primary: number | undefined;
  const pitm = inner.find((b) => b.type === 'pitm');
  if (pitm) primary = buffer[pitm.at] === 0 ? u16(buffer, pitm.at + 4) : u32(buffer, pitm.at + 4);

  const types = new Map<number, string>();
  let hidden = 0;
  const iinf = inner.find((b) => b.type === 'iinf');
  if (iinf) {
    const start = iinf.at + (buffer[iinf.at] === 0 ? 6 : 8);
    for (const infe of children(buffer, start, iinf.at + iinf.length)) {
      if (infe.type !== 'infe') continue;
      const version = buffer[infe.at] as number;
      if (version < 2) continue;
      const id = version === 2 ? u16(buffer, infe.at + 4) : u32(buffer, infe.at + 4);
      const typeAt = infe.at + (version === 2 ? 8 : 10);
      types.set(id, ascii(buffer, typeAt, 4));
      if ((buffer[infe.at + 3] as number) & 1) hidden++;
    }
  }

  const references: string[] = [];
  let derivedFrom = 0;
  let baseOf = 0;
  const iref = inner.find((b) => b.type === 'iref');
  if (iref) {
    const wide = buffer[iref.at] !== 0;
    for (const ref of children(buffer, iref.at + 4, iref.at + iref.length)) {
      const from = wide ? u32(buffer, ref.at) : u16(buffer, ref.at);
      const count = u16(buffer, ref.at + (wide ? 4 : 2));
      references.push(ref.type);
      if (from === primary && ref.type === 'dimg') derivedFrom += count;
      if (from === primary && ref.type === 'base') baseOf += count;
    }
  }

  const primaryType = primary === undefined ? undefined : types.get(primary);
  const lines = [
    `HEIF items: ${types.size} (${tally([...types.values()])}); flagged hidden: ${hidden}`,
    primary === undefined
      ? 'HEIF primary item: not stated (no pitm box)'
      : `HEIF primary item: #${primary}, type '${primaryType ?? 'unknown'}'`,
    references.length > 0 ? `HEIF item references: ${tally(references)}` : 'HEIF item references: none',
  ];
  if (derivedFrom > 0) lines.push(`the primary item is derived ('dimg') from ${derivedFrom} stored item(s)`);
  if (baseOf > 0) lines.push(`the primary item has 'base' references to ${baseOf} stored item(s)`);
  return { lines, primaryType, derivedFrom, baseOf };
}

/** The track structure of an MP4 or QuickTime movie: handler types, alternate groups, edit list entry counts. */
export async function movieStructure(reader: Reader): Promise<string[]> {
  const moov = (await topLevel(reader)).find((b) => b.type === 'moov');
  if (!moov) return ['movie: no moov box found at the top level'];
  if (moov.length > 4 * META_LIMIT) return ['movie: the moov box is larger than this reader accepts'];
  const buffer = await reader.input.read(moov.at, moov.length);
  const handlers: string[] = [];
  const lines: string[] = [];
  let index = 0;
  for (const trak of children(buffer, 0, buffer.length)) {
    if (trak.type !== 'trak') continue;
    index++;
    const inside = children(buffer, trak.at, trak.at + trak.length);
    let handler = 'unknown';
    const mdia = inside.find((b) => b.type === 'mdia');
    if (mdia) {
      const hdlr = children(buffer, mdia.at, mdia.at + mdia.length).find((b) => b.type === 'hdlr');
      if (hdlr) handler = ascii(buffer, hdlr.at + 8, 4);
    }
    handlers.push(handler);
    let alternate: number | undefined;
    const tkhd = inside.find((b) => b.type === 'tkhd');
    if (tkhd) alternate = u16(buffer, tkhd.at + (buffer[tkhd.at] === 1 ? 46 : 34));
    let edits = 0;
    const edts = inside.find((b) => b.type === 'edts');
    if (edts) {
      const elst = children(buffer, edts.at, edts.at + edts.length).find((b) => b.type === 'elst');
      if (elst) edits = u32(buffer, elst.at + 4);
    }
    if (handler === 'vide') {
      lines.push(`track ${index} (video): alternate group ${alternate ?? 'not read'}, edit list entries ${edits}`);
    }
  }
  return [`movie tracks: ${handlers.length} (${tally(handlers)})`, ...lines];
}
