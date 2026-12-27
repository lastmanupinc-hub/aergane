// TIFF and DNG reader for way W2: lists the images a file holds (the IFD chain and its SubIFDs) by tag number.
// Structure only. The DNG specification could not be read on the day this was written (the publisher's
// server refused the request), so no tag here is turned into a claim that one image precedes another.

import { Reader, count, u16, u32 } from './bytes.ts';

interface Ifd {
  label: string;
  values: Map<number, number>;
  counts: Map<number, number>;
  subIfds: number[];
  next: number;
}

async function readIfd(reader: Reader, offset: number, little: boolean, label: string): Promise<Ifd | undefined> {
  const head = await reader.bytes(offset, 2);
  if (head.length < 2) return undefined;
  const entries = u16(head, 0, little);
  const body = await reader.input.read(offset + 2, entries * 12 + 4);
  if (body.length < entries * 12 + 4) return undefined;
  const ifd: Ifd = { label, values: new Map(), counts: new Map(), subIfds: [], next: u32(body, entries * 12, little) };
  for (let i = 0; i < entries; i++) {
    const at = i * 12;
    const tag = u16(body, at, little);
    const type = u16(body, at + 2, little);
    const n = u32(body, at + 4, little);
    ifd.counts.set(tag, n);
    const value = type === 3 ? u16(body, at + 8, little) : u32(body, at + 8, little);
    ifd.values.set(tag, value);
    if (tag === 330 && (type === 4 || type === 13)) {
      if (n === 1) {
        ifd.subIfds.push(value);
      } else if (n > 1 && n <= 64) {
        const list = await reader.input.read(value, n * 4);
        for (let k = 0; k + 4 <= list.length; k += 4) ifd.subIfds.push(u32(list, k, little));
      }
    }
  }
  return ifd;
}

function describe(ifd: Ifd): string {
  const v = (tag: number) => (ifd.values.has(tag) ? String(ifd.values.get(tag)) : 'absent');
  return (
    `${ifd.label}: ImageWidth (256) ${v(256)}, ImageLength (257) ${v(257)}, NewSubfileType (254) ${v(254)}, ` +
    `Compression (259) ${v(259)}, PhotometricInterpretation (262) ${v(262)}`
  );
}

/** Evidence lines for a TIFF-structured file: every image directory it holds, and DNG tags by number. */
export async function tiffStructure(reader: Reader): Promise<string[]> {
  const head = await reader.bytes(0, 8);
  const little = head[0] === 0x49 && head[1] === 0x49;
  const big = head[0] === 0x4d && head[1] === 0x4d;
  if ((!little && !big) || head.length < 8) return ['TIFF: no byte-order mark'];
  if (u16(head, 2, little) !== 42) return ['TIFF: not a classic TIFF header (BigTIFF is not read)'];
  const lines: string[] = [];
  const seen = new Set<number>();
  let offset = u32(head, 4, little);
  let index = 0;
  let dng = false;
  let originalRaw: number | undefined;
  let total = 0;
  while (offset !== 0 && index < 16 && !seen.has(offset)) {
    seen.add(offset);
    const ifd = await readIfd(reader, offset, little, `IFD ${index}`);
    if (!ifd) {
      lines.push(`TIFF: the directory at offset ${offset} could not be read`);
      break;
    }
    total++;
    lines.push(describe(ifd));
    if (ifd.values.has(50706)) dng = true;
    if (ifd.counts.has(50828)) originalRaw = ifd.counts.get(50828);
    for (let s = 0; s < ifd.subIfds.length && s < 16; s++) {
      const subOffset = ifd.subIfds[s] as number;
      if (seen.has(subOffset)) continue;
      seen.add(subOffset);
      const sub = await readIfd(reader, subOffset, little, `IFD ${index} SubIFD ${s}`);
      if (sub) {
        total++;
        lines.push(describe(sub));
      }
    }
    offset = ifd.next;
    index++;
  }
  lines.unshift(`TIFF image directories: ${total}${dng ? '; DNGVersion (50706) present' : ''}`);
  if (originalRaw !== undefined) lines.push(`tag 50828 present: ${count(originalRaw)}`);
  return lines;
}
