// JUMBF (ISO 19566-5) as C2PA uses it: superboxes with a description box, a label and content boxes.

import { ascii, hex, u32, u64, utf8 } from './bytes.ts';

export const UUID = {
  store: '6332706100110010800000aa00389b71', // c2pa
  manifest: '63326d6100110010800000aa00389b71', // c2ma
  manifestOld: '63326d6400110010800000aa00389b71', // c2md (deprecated, still accepted)
  update: '6332756d00110010800000aa00389b71', // c2um
  compressed: '6332636d00110010800000aa00389b71', // c2cm
  assertions: '6332617300110010800000aa00389b71', // c2as
  claim: '6332636c00110010800000aa00389b71', // c2cl
  signature: '6332637300110010800000aa00389b71', // c2cs
  cbor: '63626f7200110010800000aa00389b71',
  json: '6a736f6e00110010800000aa00389b71',
  embeddedFile: '40cb0c32bb8a489da70b2ad6f47f4369',
} as const;

export interface ContentBox {
  type: string;
  /** Payload position inside the store bytes. */
  start: number;
  end: number;
}

export interface SuperBox {
  /** Type UUID of the description box, lower-case hex. */
  type: string;
  label: string;
  /** Position of the superbox inside the store bytes, header included. */
  start: number;
  /** First byte after the superbox's own 8- or 16-byte header: what a hashed URI's hash covers, to `end`. */
  bodyStart: number;
  end: number;
  children: SuperBox[];
  content: ContentBox[];
}

interface RawBox { type: string; start: number; payload: number; end: number }

function boxAt(b: Uint8Array, o: number, limit: number): RawBox {
  if (o + 8 > limit) throw new Error('a JUMBF box header runs past its container');
  let size = u32(b, o);
  const type = ascii(b, o + 4, 4);
  let payload = o + 8;
  if (size === 1) {
    if (o + 16 > limit) throw new Error('a JUMBF box header runs past its container');
    size = u64(b, o + 8);
    payload = o + 16;
  } else if (size === 0) {
    size = limit - o;
  }
  if (size < payload - o || o + size > limit) throw new Error(`JUMBF box ${type} has an impossible length`);
  return { type, start: o, payload, end: o + size };
}

function superBox(b: Uint8Array, raw: RawBox, depth: number): SuperBox {
  if (depth > 12) throw new Error('JUMBF is nested too deeply');
  const d = boxAt(b, raw.payload, raw.end);
  if (d.type !== 'jumd') throw new Error('a JUMBF superbox does not start with a description box');
  if (d.end - d.payload < 17) throw new Error('a JUMBF description box is too short');
  const type = hex(b.subarray(d.payload, d.payload + 16));
  const toggles = b[d.payload + 16]!;
  let label = '';
  if (toggles & 0x02) {
    let z = d.payload + 17;
    while (z < d.end && b[z] !== 0) z++;
    if (z >= d.end) throw new Error('a JUMBF label is not terminated');
    label = utf8(b.subarray(d.payload + 17, z));
  }
  const out: SuperBox = { type, label, start: raw.start, bodyStart: raw.payload, end: raw.end, children: [], content: [] };
  for (let o = d.end; o < raw.end; ) {
    const c = boxAt(b, o, raw.end);
    if (c.type === 'jumb') out.children.push(superBox(b, c, depth + 1));
    else out.content.push({ type: c.type, start: c.payload, end: c.end });
    o = c.end;
  }
  return out;
}

/** Parses the bytes of one manifest store (a `jumb` superbox labelled `c2pa`). */
export function parseStore(b: Uint8Array): SuperBox {
  const raw = boxAt(b, 0, b.length);
  if (raw.type !== 'jumb') throw new Error('the manifest store is not a JUMBF superbox');
  const store = superBox(b, raw, 0);
  if (store.type !== UUID.store || store.label !== 'c2pa') throw new Error('the JUMBF superbox is not a C2PA manifest store');
  return store;
}

export function child(parent: SuperBox, label: string): SuperBox | undefined {
  // C2PA 9.4.1: a label carried by more than one child box is ambiguous, and the reference is unresolved.
  const found = parent.children.filter((c) => c.label === label);
  return found.length === 1 ? found[0] : undefined;
}

/**
 * Resolves a `self#jumbf=` reference. Absolute form: `/c2pa/<manifest>/...`; relative form: relative to `manifest`.
 * Returns the box and the manifest it lies in.
 */
export function resolve(store: SuperBox, manifest: SuperBox, url: string): { box: SuperBox; manifest: SuperBox } | undefined {
  const prefix = 'self#jumbf=';
  if (!url.startsWith(prefix)) return undefined;
  let path = url.slice(prefix.length);
  if (path.includes('..')) return undefined;
  let at: SuperBox;
  let owner = manifest;
  if (path.startsWith('/')) {
    const parts = path.slice(1).split('/');
    if (parts[0] !== 'c2pa' || parts.length < 2) return undefined;
    const m = child(store, parts[1]!);
    if (!m) return undefined;
    owner = m;
    at = m;
    path = parts.slice(2).join('/');
  } else {
    at = manifest;
  }
  if (path.length > 0) {
    for (const part of path.split('/')) {
      const next = child(at, part);
      if (!next) return undefined;
      at = next;
    }
  }
  return { box: at, manifest: owner };
}

/** The one content box of a given type, or undefined when there is none or more than one. */
export function content(box: SuperBox, type: string): ContentBox | undefined {
  const found = box.content.filter((c) => c.type === type);
  return found.length === 1 ? found[0] : undefined;
}

/** An embedded file (bfdb + bidb): its media type and bytes. */
export function embeddedFile(b: Uint8Array, box: SuperBox): { mime: string; bytes: Uint8Array } | undefined {
  if (box.type !== UUID.embeddedFile) return undefined;
  const description = content(box, 'bfdb');
  const data = content(box, 'bidb');
  if (!description || !data || description.end - description.start < 2) return undefined;
  const toggles = b[description.start]!;
  if (toggles & 0x02) return undefined; // external reference: the bytes are not here
  let z = description.start + 1;
  while (z < description.end && b[z] !== 0) z++;
  const mime = utf8(b.subarray(description.start + 1, z));
  return { mime, bytes: b.subarray(data.start, data.end) };
}
