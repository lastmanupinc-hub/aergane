// Hard bindings (C2PA 16.3): does the signed hash cover the bytes of this file?
// Implemented: the data hash (c2pa.hash.data) and the BMFF hash (c2pa.hash.bmff.v2 / .v3) without Merkle trees.
// Not implemented, and reported as such: the general box hash, Merkle-tree BMFF hashes, collection and
// segment hashes.

import type { MediaInput } from '../../core/types.ts';
import { equal, feed, hashAlg, hasher, hex, u64be } from './bytes.ts';
import type { HashAlg } from './bytes.ts';
import { bin, get, isMap, list, str } from './cbor.ts';
import type { Cbor } from './cbor.ts';
import { C2PA_BMFF_UUID, bmffBoxAt, bmffTopLevel } from './locate.ts';
import type { BmffBox, Span } from './locate.ts';

export interface BindingResult {
  ok: boolean;
  detail: string;
}

/**
 * C2PA 14.10.1.2: "exactly one hard binding to content assertion - either a c2pa.hash.data, a c2pa.hash.boxes, a
 * c2pa.hash.collection.data, a c2pa.hash.segment, c2pa.hash.bmff.v2 (deprecated), or a c2pa.hash.bmff.v3".
 * Not in the list: c2pa.hash.bmff ("Validators shall ignore any c2pa.hash.bmff assertions", 16.3.2.1) and
 * c2pa.hash.multi-asset ("not itself considered a hard binding", 12.2.2.8).
 */
export const HARD_BINDING_LABELS = ['c2pa.hash.data', 'c2pa.hash.boxes', 'c2pa.hash.collection.data', 'c2pa.hash.segment', 'c2pa.hash.bmff.v2', 'c2pa.hash.bmff.v3'];

export function isHardBinding(label: string): boolean {
  return HARD_BINDING_LABELS.includes(label.replace(/__\d+$/, ''));
}

function algOf(assertion: Cbor, claimAlg: string | undefined): HashAlg | undefined {
  return hashAlg(str(get(assertion, 'alg')) ?? claimAlg);
}

/**
 * c2pa.hash.data: every byte of the file in order, except the exclusion ranges. W5 accepts an exclusion only where
 * it lies inside the container's wrapping of the manifest store (`carried`): 14.12.1.1 has the validator "ensure that
 * the data contained within the exclusion range containing the C2PA Manifest Store consists of only the C2PA Manifest
 * Store and any appropriate padding". The specification also lets a generator leave metadata out of the hash and has
 * the validator report it; W5 is stricter: bytes left out of the hash are bytes it cannot call unchanged.
 */
export async function dataHash(input: MediaInput, assertion: Cbor, claimAlg: string | undefined, carried: readonly Span[]): Promise<BindingResult> {
  const alg = algOf(assertion, claimAlg);
  const expected = bin(get(assertion, 'hash'));
  if (!alg || !expected) return { ok: false, detail: 'the data hash names no supported algorithm or carries no hash' };
  const ranges: { start: number; length: number }[] = [];
  for (const e of list(get(assertion, 'exclusions'))) {
    const start = get(e, 'start');
    const length = get(e, 'length');
    if (typeof start !== 'number' || typeof length !== 'number' || !Number.isSafeInteger(start) || !Number.isSafeInteger(length) || start < 0 || length < 0) {
      return { ok: false, detail: 'a data hash exclusion is malformed' };
    }
    if (!carried.some((c) => start >= c.start && start + length <= c.end)) {
      return { ok: false, detail: `the data hash leaves out bytes ${start} to ${start + length}, which lie outside the embedded content credentials: the signed hash does not cover them, so W5 cannot say they are unchanged` };
    }
    ranges.push({ start, length });
  }
  const h = hasher(alg);
  let at = 0;
  let excluded = 0;
  for (const r of ranges) {
    if (r.start < at || r.start + r.length > input.size) return { ok: false, detail: 'the data hash exclusions overlap, are out of order or lie past the end of the file' };
    await feed(input, h, at, r.start);
    at = r.start + r.length;
    excluded += r.length;
  }
  await feed(input, h, at, input.size);
  const ok = equal(await h.digest(), expected);
  return {
    ok,
    detail: ok
      ? `data hash (${alg}) matches all ${input.size - excluded} bytes outside ${ranges.length} excluded range(s) of ${excluded} bytes`
      : `data hash (${alg}) does not match the bytes of this file: it was changed after signing, or the manifest belongs to another file`,
  };
}

interface Exclusion {
  path: { name: string; index: number | undefined }[];
  length: number | undefined;
  version: number | undefined;
  flags: Uint8Array | undefined;
  exact: boolean;
  data: { offset: number; value: Uint8Array }[];
  subset: { offset: number; length: number }[];
}

function readExclusion(e: Cbor): Exclusion | string {
  const xpath = str(get(e, 'xpath'));
  if (!xpath || !xpath.startsWith('/') || xpath.includes('//')) return 'a BMFF hash exclusion has no absolute xpath';
  const path: Exclusion['path'] = [];
  for (const part of xpath.slice(1).split('/')) {
    const m = /^(.{4})(?:\[(\d+)\])?$/.exec(part);
    if (!m) return `the xpath "${xpath}" is outside the form the specification allows`;
    path.push({ name: m[1]!, index: m[2] === undefined ? undefined : Number(m[2]) });
  }
  const num = (key: string) => { const v = get(e, key); return typeof v === 'number' ? v : undefined; };
  const data: Exclusion['data'] = [];
  for (const d of list(get(e, 'data'))) {
    const offset = get(d, 'offset');
    const value = bin(get(d, 'value'));
    if (typeof offset !== 'number' || !value) return 'a BMFF hash exclusion has a malformed data match';
    data.push({ offset, value });
  }
  const subset: Exclusion['subset'] = [];
  for (const s of list(get(e, 'subset'))) {
    const offset = get(s, 'offset');
    const length = get(s, 'length');
    if (typeof offset !== 'number' || typeof length !== 'number') return 'a BMFF hash exclusion has a malformed subset';
    subset.push({ offset, length });
  }
  return { path, length: num('length'), version: num('version'), flags: bin(get(e, 'flags')), exact: get(e, 'exact') !== false, data, subset };
}

interface Excluded { start: number; end: number; subset: Exclusion['subset'] }

async function matches(input: MediaInput, box: BmffBox, x: Exclusion): Promise<boolean> {
  if (x.length !== undefined && x.length !== box.end - box.start) return false;
  if (x.version !== undefined || x.flags !== undefined) {
    const full = await input.read(box.start + box.header, 4);
    if (full.length < 4) return false;
    if (x.version !== undefined && full[0] !== x.version) return false;
    if (x.flags !== undefined) {
      if (x.flags.length !== 3) return false;
      for (let i = 0; i < 3; i++) {
        const have = full[1 + i]!;
        const want = x.flags[i]!;
        if (x.exact ? have !== want : (have & want) !== want) return false;
      }
    }
  }
  for (const d of x.data) {
    const have = await input.read(box.start + d.offset, d.value.length);
    if (!equal(have, d.value)) return false;
  }
  return true;
}

/** Boxes matching one exclusion: the path is walked from the root; a non-leaf name must be a plain container. */
async function findExcluded(input: MediaInput, top: BmffBox[], x: Exclusion, out: Excluded[]): Promise<void> {
  const walk = async (boxes: BmffBox[], depth: number): Promise<void> => {
    const step = x.path[depth]!;
    let nth = 0;
    for (const box of boxes) {
      if (box.type !== step.name) continue;
      nth++;
      if (step.index !== undefined && step.index !== nth) continue;
      if (depth === x.path.length - 1) {
        if (await matches(input, box, x)) out.push({ start: box.start, end: box.end, subset: x.subset });
        continue;
      }
      const children: BmffBox[] = [];
      for (let o = box.start + box.header; o + 8 <= box.end; ) {
        const child = await bmffBoxAt(input, o, box.end);
        children.push(child);
        o = child.end;
      }
      await walk(children, depth + 1);
    }
  };
  await walk(top, 0);
}

/**
 * c2pa.hash.bmff.v2 / .v3 with a single `hash` and no Merkle tree: every byte of the file except the excluded
 * boxes (or their excluded subsets); before the bytes of each top-level box that is not wholly excluded, its
 * absolute offset as 8 big-endian bytes.
 */
export async function bmffHash(input: MediaInput, label: string, assertion: Cbor, claimAlg: string | undefined): Promise<BindingResult> {
  const version = /\.v(\d+)(?:__\d+)?$/.exec(label)?.[1];
  if (version !== '2' && version !== '3') return { ok: false, detail: `${label} is a BMFF hash version W5 does not validate (only v2 and v3)` };
  if (get(assertion, 'merkle') !== undefined) return { ok: false, detail: 'the BMFF hash uses a Merkle tree, which W5 does not validate' };
  const alg = algOf(assertion, claimAlg);
  const expected = bin(get(assertion, 'hash'));
  if (!alg || !expected) return { ok: false, detail: 'the BMFF hash names no supported algorithm or carries no hash' };
  const exclusions: Exclusion[] = [];
  // 14.12.2: without an exclusions array of at least one entry the assertion is malformed.
  if (list(get(assertion, 'exclusions')).length === 0) return { ok: false, detail: 'the BMFF hash carries no exclusion list' };
  let manifestBoxExcluded = false;
  for (const e of list(get(assertion, 'exclusions'))) {
    const x = readExclusion(e);
    if (typeof x === 'string') return { ok: false, detail: x };
    // A.5.5 requires two exclusions (the C2PA uuid box, and mfra); 14.12.2 also names free and skip. W5 accepts these
    // top-level boxes and no other: any other excluded box holds bytes the signed hash does not cover.
    const top = x.path.length === 1 ? x.path[0]!.name : '';
    const c2paBox = top === 'uuid' && x.data.some((d) => d.offset === 8 && hex(d.value) === C2PA_BMFF_UUID);
    if (c2paBox && x.subset.length === 0) manifestBoxExcluded = true;
    if (!c2paBox && top !== 'mfra' && top !== 'free' && top !== 'skip') {
      return { ok: false, detail: `the BMFF hash leaves out "${x.path.map((p) => '/' + p.name + (p.index === undefined ? '' : `[${p.index}]`)).join('')}", which is not the content credentials box: the signed hash does not cover those bytes, so W5 cannot say they are unchanged` };
    }
    exclusions.push(x);
  }
  if (!manifestBoxExcluded) return { ok: false, detail: 'the BMFF hash does not exclude the content credentials box as the specification requires (A.5.5)' };
  const top = await bmffTopLevel(input);
  const excluded: Excluded[] = [];
  for (const x of exclusions) await findExcluded(input, top, x, excluded);
  excluded.sort((a, b) => a.start - b.start || b.end - a.end);
  // Drop a box nested inside a wholly excluded one.
  const flat: Excluded[] = [];
  for (const e of excluded) {
    const last = flat[flat.length - 1];
    if (last && e.start < last.end && last.subset.length === 0) continue;
    if (last && e.start < last.end) return { ok: false, detail: 'BMFF hash exclusions overlap in a way W5 does not validate' };
    flat.push(e);
  }
  const h = hasher(alg);
  let hashed = 0;
  const include = async (start: number, end: number) => {
    if (end > start) { await feed(input, h, start, end); hashed += end - start; }
  };
  for (const box of top) {
    const inside = flat.filter((e) => e.start >= box.start && e.end <= box.end);
    if (inside.length === 1 && inside[0]!.start === box.start && inside[0]!.end === box.end && inside[0]!.subset.length === 0) continue;
    h.update(u64be(box.start));
    let at = box.start;
    for (const e of inside) {
      await include(at, e.start);
      if (e.subset.length > 0) {
        // A subset names the excluded parts of the box; the rest of the box is hashed.
        let next = e.start;
        for (const s of e.subset) {
          const from = Math.min(e.end, e.start + s.offset);
          if (from < next) return { ok: false, detail: 'a BMFF hash subset is out of order' };
          await include(next, from);
          next = s.length === 0 ? e.end : Math.min(e.end, from + s.length);
        }
        await include(next, e.end);
      }
      at = e.end;
    }
    await include(at, box.end);
  }
  const ok = equal(await h.digest(), expected);
  return {
    ok,
    detail: ok
      ? `BMFF hash v${version} (${alg}) matches ${hashed} bytes in ${top.length} top-level boxes outside ${flat.length} excluded box(es)`
      : `BMFF hash v${version} (${alg}) does not match the bytes of this file: it was changed after signing, or the manifest belongs to another file`,
  };
}

/** Validates the one hard binding of the active manifest against the file. */
export async function validateBinding(input: MediaInput, label: string, assertion: Cbor, claimAlg: string | undefined, carried: readonly Span[]): Promise<BindingResult> {
  if (!isMap(assertion)) return { ok: false, detail: `${label} is not a CBOR map` };
  const base = label.replace(/__\d+$/, '');
  if (base === 'c2pa.hash.data') return dataHash(input, assertion, claimAlg, carried);
  if (base.startsWith('c2pa.hash.bmff')) return bmffHash(input, base, assertion, claimAlg);
  return { ok: false, detail: `the hard binding ${base} is a kind W5 does not validate (it validates c2pa.hash.data and c2pa.hash.bmff.v2/.v3 without Merkle trees)` };
}
