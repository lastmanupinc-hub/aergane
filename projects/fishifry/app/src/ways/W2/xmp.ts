// XMP reader for way W2. Finds the StandardXMP and ExtendedXMP of a JPEG (Adobe XMP Specification Part 3),
// and in it the container directories and image semantics that Google's formats define
// (Dynamic Depth 1.0; Motion Photo format 1.0). Namespace-aware, so a writer's choice of prefix does not matter.

import { Reader, ascii, startsWithAscii, u32 } from './bytes.ts';
import type { AppSegment } from './jpeg.ts';

export interface XmlAttr {
  ns: string;
  local: string;
  value: string;
}

export interface XmlNode {
  ns: string;
  local: string;
  attrs: XmlAttr[];
  children: XmlNode[];
  text: string;
}

const RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns';
const XML = 'http://www.w3.org/XML/1998/namespace';
const XMP_NOTE = 'http://ns.adobe.com/xmp/note';
const DD_CONTAINER = 'http://ns.google.com/photos/dd/1.0/container';
const DD_IMAGE = 'http://ns.google.com/photos/dd/1.0/image';
const G_CONTAINER = 'http://ns.google.com/photos/1.0/container';
const G_IMAGE = 'http://ns.google.com/photos/1.0/image';
const G_DEPTH = 'http://ns.google.com/photos/1.0/depthmap';

/** Writers differ on the trailing '/' or '#'; the name without it identifies the namespace. */
function norm(uri: string): string {
  return uri.replace(/[/#]+$/, '');
}

function decodeEntities(value: string): string {
  if (value.length > 8192 || value.indexOf('&') < 0) return value;
  return value.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, name: string) => {
    if (name === 'amp') return '&';
    if (name === 'lt') return '<';
    if (name === 'gt') return '>';
    if (name === 'quot') return '"';
    if (name === 'apos') return "'";
    const code = name[1] === 'x' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
    return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}

function isSpace(c: string | undefined): boolean {
  return c === ' ' || c === '\n' || c === '\r' || c === '\t';
}

function nameEnd(src: string, from: number): number {
  let i = from;
  while (i < src.length) {
    const c = src[i] as string;
    if (isSpace(c) || c === '=' || c === '>' || c === '/' || c === '<') break;
    i++;
  }
  return i;
}

function skipSpace(src: string, from: number): number {
  let i = from;
  while (i < src.length && isSpace(src[i])) i++;
  return i;
}

/** A small XML reader: elements, attributes, text, namespaces. Enough for an XMP packet; not a validator. */
export function parseXml(src: string): XmlNode {
  const root: XmlNode = { ns: '', local: '#root', attrs: [], children: [], text: '' };
  const stack: { node: XmlNode; scope: Map<string, string> }[] = [{ node: root, scope: new Map([['xml', XML]]) }];
  const n = src.length;
  let i = 0;
  while (i < n) {
    const top = stack[stack.length - 1] as { node: XmlNode; scope: Map<string, string> };
    const lt = src.indexOf('<', i);
    if (lt < 0) {
      top.node.text += decodeEntities(src.slice(i));
      break;
    }
    if (lt > i) top.node.text += decodeEntities(src.slice(i, lt));
    if (src.startsWith('<?', lt)) {
      const e = src.indexOf('?>', lt + 2);
      i = e < 0 ? n : e + 2;
      continue;
    }
    if (src.startsWith('<!--', lt)) {
      const e = src.indexOf('-->', lt + 4);
      i = e < 0 ? n : e + 3;
      continue;
    }
    if (src.startsWith('<![CDATA[', lt)) {
      const e = src.indexOf(']]>', lt + 9);
      top.node.text += src.slice(lt + 9, e < 0 ? n : e);
      i = e < 0 ? n : e + 3;
      continue;
    }
    if (src.startsWith('<!', lt)) {
      const e = src.indexOf('>', lt + 2);
      i = e < 0 ? n : e + 1;
      continue;
    }
    if (src.startsWith('</', lt)) {
      const e = src.indexOf('>', lt + 2);
      if (stack.length > 1) stack.pop();
      i = e < 0 ? n : e + 1;
      continue;
    }

    let j = nameEnd(src, lt + 1);
    const qname = src.slice(lt + 1, j);
    const raw: [string, string][] = [];
    let selfClosing = false;
    for (;;) {
      j = skipSpace(src, j);
      if (j >= n) break;
      const c = src[j];
      if (c === '>') {
        j++;
        break;
      }
      if (c === '/') {
        selfClosing = true;
        const e = src.indexOf('>', j);
        j = e < 0 ? n : e + 1;
        break;
      }
      const ae = nameEnd(src, j);
      if (ae === j) {
        j++;
        continue;
      }
      const attrName = src.slice(j, ae);
      j = skipSpace(src, ae);
      if (src[j] !== '=') {
        raw.push([attrName, '']);
        continue;
      }
      j = skipSpace(src, j + 1);
      const quote = src[j];
      if (quote !== '"' && quote !== "'") continue;
      const qe = src.indexOf(quote, j + 1);
      const end = qe < 0 ? n : qe;
      raw.push([attrName, src.slice(j + 1, end)]);
      j = end + 1;
    }
    i = j;

    let scope = top.scope;
    if (raw.some(([name]) => name === 'xmlns' || name.startsWith('xmlns:'))) {
      scope = new Map(scope);
      for (const [name, value] of raw) {
        if (name === 'xmlns') scope.set('', norm(decodeEntities(value)));
        else if (name.startsWith('xmlns:')) scope.set(name.slice(6), norm(decodeEntities(value)));
      }
    }
    const split = (name: string, isAttr: boolean): [string, string] => {
      const colon = name.indexOf(':');
      if (colon < 0) return [isAttr ? '' : scope.get('') ?? '', name];
      return [scope.get(name.slice(0, colon)) ?? '', name.slice(colon + 1)];
    };
    const [ns, local] = split(qname, false);
    const node: XmlNode = { ns, local, attrs: [], children: [], text: '' };
    for (const [name, value] of raw) {
      if (name === 'xmlns' || name.startsWith('xmlns:')) continue;
      const [ans, alocal] = split(name, true);
      node.attrs.push({ ns: ans, local: alocal, value: decodeEntities(value) });
    }
    top.node.children.push(node);
    if (!selfClosing) stack.push({ node, scope });
  }
  return root;
}

export interface DirectoryItem {
  mime?: string;
  semantic?: string;
  length?: number;
  padding?: number;
  dataUri?: string;
}

export interface Directory {
  family: 'dynamic-depth' | 'gcontainer';
  items: DirectoryItem[];
}

/** An Image element of Dynamic Depth: what the image is for, and which directory item holds it. */
export interface ImageRef {
  semantic?: string;
  uri?: string;
}

export interface XmpFacts {
  directories: Directory[];
  images: ImageRef[];
  /** A property named Data in the namespace http://ns.google.com/photos/1.0/image/. */
  gimage?: { base64Length: number };
  gimageMime?: string;
  hasGDepth: boolean;
  extendedGuid?: string;
}

function* walk(node: XmlNode): Generator<XmlNode> {
  const stack: XmlNode[] = [node];
  while (stack.length > 0) {
    const current = stack.pop() as XmlNode;
    yield current;
    for (let i = current.children.length - 1; i >= 0; i--) stack.push(current.children[i] as XmlNode);
  }
}

function integer(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const t = value.trim();
  return /^\d{1,15}$/.test(t) ? Number(t) : undefined;
}

const ITEM_PROPERTIES: ReadonlySet<string> = new Set(['Mime', 'Semantic', 'Length', 'Padding', 'DataURI']);

/** The properties of one directory entry, wherever its writer put them under the rdf:li (attribute or element). */
function directoryItem(li: XmlNode): DirectoryItem {
  const found = new Map<string, string>();
  for (const node of walk(li)) {
    for (const attr of node.attrs) {
      if (attr.ns !== RDF && attr.ns !== XML && ITEM_PROPERTIES.has(attr.local) && !found.has(attr.local)) {
        found.set(attr.local, attr.value);
      }
    }
    if (node !== li && node.ns !== RDF && ITEM_PROPERTIES.has(node.local) && node.children.length === 0 && !found.has(node.local)) {
      found.set(node.local, node.text.trim());
    }
  }
  return {
    mime: found.get('Mime'),
    semantic: found.get('Semantic'),
    length: integer(found.get('Length')),
    padding: integer(found.get('Padding')),
    dataUri: found.get('DataURI'),
  };
}

/** The value of property `local` in namespace `ns` on a node: as an attribute, or as a child element with text. */
function property(node: XmlNode, ns: string, local: string): string | undefined {
  for (const attr of node.attrs) {
    if (attr.ns === ns && attr.local === local) return attr.value;
  }
  for (const child of node.children) {
    if (child.ns === ns && child.local === local && child.children.length === 0) return child.text.trim();
  }
  return undefined;
}

export function readXmp(text: string): XmpFacts {
  const facts: XmpFacts = { directories: [], images: [], hasGDepth: false };
  const root = parseXml(text);
  for (const node of walk(root)) {
    if (node.local === 'Directory' && (node.ns === DD_CONTAINER || node.ns === G_CONTAINER)) {
      const items: DirectoryItem[] = [];
      for (const inner of walk(node)) {
        if (inner.ns === RDF && inner.local === 'Seq') {
          for (const li of inner.children) {
            if (li.ns === RDF && li.local === 'li') items.push(directoryItem(li));
          }
          break;
        }
      }
      facts.directories.push({ family: node.ns === DD_CONTAINER ? 'dynamic-depth' : 'gcontainer', items });
    }
    const semantic = property(node, DD_IMAGE, 'ItemSemantic');
    const uri = property(node, DD_IMAGE, 'ItemURI');
    if (semantic !== undefined || uri !== undefined) facts.images.push({ semantic, uri });

    const data = property(node, G_IMAGE, 'Data');
    if (data !== undefined && facts.gimage === undefined) facts.gimage = { base64Length: data.length };
    const gimageMime = property(node, G_IMAGE, 'Mime');
    if (gimageMime !== undefined && facts.gimageMime === undefined) facts.gimageMime = gimageMime;
    if (property(node, G_DEPTH, 'Data') !== undefined) facts.hasGDepth = true;
    const guid = property(node, XMP_NOTE, 'HasExtendedXMP');
    if (guid !== undefined && facts.extendedGuid === undefined) facts.extendedGuid = guid.trim();
  }
  return facts;
}

const STANDARD = 'http://ns.adobe.com/xap/1.0/\0';
const EXTENSION = 'http://ns.adobe.com/xmp/extension/\0';
const EXTENDED_LIMIT = 256 * 1024 * 1024;

export interface JpegXmp {
  facts: XmpFacts;
  /** Plain statements about what was and was not read. */
  notes: string[];
}

function merge(into: XmpFacts, from: XmpFacts): void {
  into.directories.push(...from.directories);
  into.images.push(...from.images);
  if (into.gimage === undefined) into.gimage = from.gimage;
  if (into.gimageMime === undefined) into.gimageMime = from.gimageMime;
  into.hasGDepth = into.hasGDepth || from.hasGDepth;
  if (into.extendedGuid === undefined) into.extendedGuid = from.extendedGuid;
}

/** Reads the StandardXMP, then the ExtendedXMP whose GUID the StandardXMP names (only that one, as Part 3 requires). */
export async function jpegXmp(reader: Reader, segments: readonly AppSegment[]): Promise<JpegXmp> {
  const facts: XmpFacts = { directories: [], images: [], hasGDepth: false };
  const notes: string[] = [];
  const decoder = new TextDecoder('utf-8');
  const chunks: { guid: string; full: number; offset: number; at: number; length: number }[] = [];

  for (const segment of segments) {
    if (segment.marker !== 0xe1) continue;
    const head = await reader.bytes(segment.payloadOffset, 80);
    if (startsWithAscii(head, STANDARD)) {
      const body = await reader.input.read(segment.payloadOffset + STANDARD.length, segment.payloadLength - STANDARD.length);
      merge(facts, readXmp(decoder.decode(body)));
    } else if (startsWithAscii(head, EXTENSION) && segment.payloadLength >= EXTENSION.length + 40) {
      const g = EXTENSION.length;
      chunks.push({
        guid: ascii(head, g, 32),
        full: u32(head, g + 32),
        offset: u32(head, g + 36),
        at: segment.payloadOffset + g + 40,
        length: segment.payloadLength - g - 40,
      });
    }
  }

  if (chunks.length > 0) {
    const guid = facts.extendedGuid;
    const mine = guid === undefined ? [] : chunks.filter((c) => c.guid === guid);
    if (guid === undefined) {
      notes.push(`ExtendedXMP segments present (${chunks.length}) but the StandardXMP names no xmpNote:HasExtendedXMP; not read`);
    } else if (mine.length === 0) {
      notes.push(`ExtendedXMP segments present (${chunks.length}) but none carries the GUID the StandardXMP names; not read`);
    } else {
      const full = (mine[0] as { full: number }).full;
      const sorted = [...mine].sort((a, b) => a.offset - b.offset);
      let expected = 0;
      let whole = full <= EXTENDED_LIMIT && sorted.every((c) => c.full === full);
      for (const c of sorted) {
        if (c.offset !== expected) whole = false;
        expected += c.length;
      }
      if (expected !== full) whole = false;
      if (!whole) {
        notes.push('ExtendedXMP is incomplete or inconsistent (its portions do not add up to the stated length); not read');
      } else {
        const all = new Uint8Array(full);
        for (const c of sorted) all.set(await reader.input.read(c.at, c.length), c.offset);
        merge(facts, readXmp(decoder.decode(all)));
        if (mine.length < chunks.length) notes.push(`${chunks.length - mine.length} ExtendedXMP segment(s) with another GUID ignored`);
      }
    }
  }
  return { facts, notes };
}
