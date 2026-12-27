// Way W7, kind 1: a tone map applied to 8-bit samples (brightness, exposure, contrast, levels, gamma, a channel gain
// such as "warm" or "cool").
//
// The principle (W7 facts F-0001, "the thin range"): a map T from levels 0..255 to levels 0..255 that pulls levels
// apart cannot produce every level. A picture that went through T and was stored without loss uses only levels T can
// produce; the levels in between are empty. A camera picture has no such pattern (Stamm & Liu 2010: "None of the
// histograms contain sudden zeros or impulsive peaks"). W7 says "found" only when every sample of a channel lies on
// a level the named map can produce, the map leaves enough levels out, and all of those are empty.
//
// Two families are listed:
//   linear   T(u) = clip(round(gain * u + offset)), gain above 1. The gain is estimated from the used levels with no
//            grid (they must form a digital straight line). The offset is in the samples only up to a whole number of
//            earlier levels, so it is read by a fixed rule and the finding says so.
//   gamma    T(u) = round(255 * (u / 255) ^ g), g from a fixed list (two decimals, and their reciprocals).
// A map that only pushes levels together (gain below 1, a fade) leaves no empty level and is not found here.
//
// What comes back: exact where the map sent one earlier level to a level; an estimate where it merged several
// (the middle one) or clipped them at 0 or 255 (the nearest one).

import type { EditFound, Raster } from '../../core/types.ts';
import { CHANNELS, histograms, mapChannels, moreColoursThan, opaque } from './raster.ts';
import type { Channel } from './raster.ts';

// ---------- thresholds, each with its reason ----------

/** 64 x 64 pixels. Below it a channel has too few samples to fill its levels, and levels are empty by accident. */
export const MIN_SAMPLES = 4096;
/** A channel that uses fewer levels is a drawing or a screenshot of text, not a photograph's tone range. */
export const MIN_LEVELS = 32;
/** Empty levels the map must explain, each lying between two used levels it can produce. One or two happen by accident. */
export const MIN_GAPS = 8;
/** Of the levels the map can produce between the lowest and highest used, at least 3 in 4 are used. Otherwise a sparse set of levels would fit some map. */
export const MIN_COVER = { used: 3, of: 4 } as const;
/** No look stretches a photo fourfold; 6 bits brought to 8 (gain 4, or 255/63 = 4.05) or fewer is storage, not an edit. */
export const MAX_GAIN = 3.9;
/** A picture of 256 colours or fewer came through a palette (raster.ts). */
export const PALETTE = 256;
/** How many earlier levels may be missing between two used levels while the line is followed. */
const MAX_STEP = 8;
/** Gains searched from here; a gain below 1 merges levels and leaves no empty one. */
const LOWEST_GAIN = 0.5;
/** An interval of gains narrower than this is taken as empty (sixteen digits are all a double has). */
const MIN_WIDTH = 1e-9;
/** The offset is read against these levels in turn: the middle level as 128, as 127.5, and 0 (a plain gain). */
const PIVOTS = [128, 127.5, 0] as const;
/**
 * Maps that are storage, not a look somebody chose; each leaves the very pattern of a stretch, and undoing it would
 * return a washed-out or darkened picture. [gain, offset]: a video frame stored at levels 16 to 235 and brought to
 * 0 to 255 by its player; 7 bits brought to 8 by a shift; 7 bits brought to 8 by scaling.
 * A real contrast of exactly x2 cannot be told from the second and is not found either.
 */
const STORAGE: readonly (readonly [number, number])[] = [
  [255 / 219, (-16 * 255) / 219],
  [2, 0],
  [255 / 127, 0],
];
/**
 * Editors differ in how they round a value that lies halfway between two levels, and many compute in 32-bit floats.
 * A value within this distance of halfway may have become either level, so both count as levels the map can produce.
 * 1/4096 of a level: wider than 32-bit rounding on a scale of 255, and it widens a map's range by under 1 level in 2000.
 */
export const TIE = 1 / 4096;
/**
 * A map found in one channel is taken for another channel too when it can produce every level used there and
 * explains at least this many empty levels there: an edit of the whole picture is then undone in every channel,
 * not in the channels with the widest range only.
 */
export const ADOPT_GAPS = 3;

// ---------- powers by fixed arithmetic ----------

const LN2 = 0.6931471805599453;

/** Natural logarithm of x, 0 < x <= 1, by a fixed series. */
export function ln(x: number): number {
  let m = x;
  let doublings = 0;
  for (let n = 0; n < 1100 && m < 0.5; n += 1) {
    m *= 2;
    doublings += 1;
  }
  const z = (m - 1) / (m + 1);
  const zz = z * z;
  let term = z;
  let sum = 0;
  for (let n = 0; n < 24; n += 1) {
    sum += term / (2 * n + 1);
    term *= zz;
  }
  return 2 * sum - doublings * LN2;
}

/** e to the power y, y <= 0, by a fixed series. */
export function exp(y: number): number {
  const halvings = Math.floor(-y / LN2);
  const r = y + halvings * LN2;
  let term = 1;
  let sum = 1;
  for (let n = 1; n <= 24; n += 1) {
    term *= r / n;
    sum += term;
  }
  for (let n = 0; n < halvings && n < 1100; n += 1) sum *= 0.5;
  return sum;
}

/** x to the power g for 0 <= x <= 1 and g > 0. The same digits on every engine. */
export function power(x: number, g: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  return exp(g * ln(x));
}

// ---------- a map as a table, and what a histogram says about it ----------

const clip = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : v);

/**
 * A map as W7 holds it: for every earlier level u the value before rounding, and the one or two levels it may have
 * become (two when the value lies within TIE of halfway).
 */
export interface ToneMap {
  values: Float64Array;
  lower: Uint8Array;
  upper: Uint8Array;
}

function mapOf(value: (u: number) => number): ToneMap {
  const values = new Float64Array(256);
  const lower = new Uint8Array(256);
  const upper = new Uint8Array(256);
  for (let u = 0; u < 256; u += 1) {
    const v = value(u);
    values[u] = v;
    lower[u] = clip(Math.floor(v + 0.5 - TIE));
    upper[u] = clip(Math.floor(v + 0.5 + TIE));
  }
  return { values, lower, upper };
}

/** T(u) = clip(round(gain * u + offset)) for every earlier level u. */
export function linearMap(gain: number, offset: number): ToneMap {
  return mapOf((u) => gain * u + offset);
}

/** T(u) = round(255 * (u / 255) ^ g) for every earlier level u. */
export function gammaMap(g: number): ToneMap {
  return mapOf((u) => 255 * power(u / 255, g));
}

interface Stats {
  /** Lowest and highest used level. */
  low: number;
  high: number;
  /** Used levels. */
  used: number;
  /** Levels from `low` to `high` the map can produce. */
  producible: number;
  /** Levels from `low` to `high` the map cannot produce. All are empty, or there are no stats. */
  gaps: number;
  /** Of those, the ones lying between two used levels with no other producible level in between. */
  proved: number;
  /** Samples in the channel. */
  samples: number;
}

/** What the histogram says about a map; undefined when a used level is one the map cannot produce. */
function statsOf(map: ToneMap, hist: Uint32Array): Stats | undefined {
  const can = new Uint8Array(256);
  for (let u = 0; u < 256; u += 1) {
    can[map.lower[u]!] = 1;
    can[map.upper[u]!] = 1;
  }
  let low = -1;
  let high = -1;
  let used = 0;
  let samples = 0;
  for (let s = 0; s < 256; s += 1) {
    if (hist[s]! === 0) continue;
    if (can[s] === 0) return undefined;
    if (low < 0) low = s;
    high = s;
    used += 1;
    samples += hist[s]!;
  }
  if (low < 0) return undefined;
  let producible = 0;
  let proved = 0;
  let run = 0; // levels the map cannot produce since the last one it can
  let before = false; // was that last one used
  for (let s = low; s <= high; s += 1) {
    if (can[s] === 0) {
      run += 1;
      continue;
    }
    producible += 1;
    const here = hist[s]! > 0;
    if (before && here) proved += run;
    run = 0;
    before = here;
  }
  return { low, high, used, producible, gaps: high - low + 1 - producible, proved, samples };
}

function thin(stats: Stats, gaps: number = MIN_GAPS): boolean {
  return (
    stats.samples >= MIN_SAMPLES &&
    stats.used >= MIN_LEVELS &&
    stats.proved >= gaps &&
    stats.used * MIN_COVER.of >= stats.producible * MIN_COVER.used
  );
}

interface Inverse {
  table: Uint8Array;
  /** Samples on a level that one earlier level leads to. */
  exact: number;
  /** Samples on a level that several earlier levels lead to. */
  merged: number;
}

/**
 * The earlier level for every level. One earlier level: that one. Several: with `clipped`, the one nearest the
 * picture for levels 0 and 255 (the highest that gives 0, the lowest that gives 255); otherwise the middle one,
 * the lower of two.
 */
function inverseOf(map: ToneMap, hist: Uint32Array, clipped: boolean): Inverse {
  const first = new Int16Array(256).fill(-1);
  const last = new Int16Array(256).fill(-1);
  for (let u = 0; u < 256; u += 1) {
    for (const s of [map.lower[u]!, map.upper[u]!]) {
      if (first[s]! < 0) first[s] = u;
      last[s] = u;
    }
  }
  const table = new Uint8Array(256);
  let exact = 0;
  let merged = 0;
  for (let s = 0; s < 256; s += 1) {
    const a = first[s]!;
    const b = last[s]!;
    if (a < 0) {
      table[s] = s; // no sample lies here
      continue;
    }
    if (a === b) exact += hist[s]!;
    else merged += hist[s]!;
    if (clipped && s === 0) table[s] = b;
    else if (clipped && s === 255) table[s] = a;
    else table[s] = Math.floor((a + b) / 2);
  }
  return { table, exact, merged };
}

// ---------- what is found in one channel ----------

export interface ChannelTone {
  channel: Channel;
  family: 'linear' | 'gamma';
  /** The edit's name, as the finding states it. */
  kind: string;
  /** Linear: the gain and the offset as read. Gamma: the exponent. */
  gain?: number;
  offset?: number;
  gamma?: number;
  /** T: what each earlier level was sent to. */
  map: ToneMap;
  /** The earlier level taken for each level. */
  inverse: Uint8Array;
  low: number;
  high: number;
  used: number;
  producible: number;
  gaps: number;
  samples: number;
  exact: number;
  merged: number;
  /** What the samples do not say, in words. */
  caveat: string;
}

function build(
  channel: Channel,
  hist: Uint32Array,
  map: ToneMap,
  stats: Stats,
  rest: Pick<ChannelTone, 'family' | 'kind' | 'caveat' | 'gain' | 'offset' | 'gamma'>,
): ChannelTone {
  const inverse = inverseOf(map, hist, rest.family === 'linear');
  return {
    channel,
    ...rest,
    map,
    inverse: inverse.table,
    low: stats.low,
    high: stats.high,
    used: stats.used,
    producible: stats.producible,
    gaps: stats.gaps,
    samples: stats.samples,
    exact: inverse.exact,
    merged: inverse.merged,
  };
}

/**
 * The linear family. The used levels from 1 to 254 (0 and 255 may hold clipped samples) are followed outward from
 * the fullest one: each next used level is the image of the next earlier level, or of one up to MAX_STEP further
 * when earlier levels were unused. Two levels s, t that are images of earlier levels d apart bound the gain:
 * (|s - t| - 1) / d < gain < (|s - t| + 1) / d (each widened by TIE). The used levels fit a line exactly when all
 * those bounds leave an interval; its middle is the gain.
 */
function linear(channel: Channel, hist: Uint32Array): ChannelTone | undefined {
  const levels: number[] = [];
  for (let s = 1; s <= 254; s += 1) if (hist[s]! > 0) levels.push(s);
  const count = levels.length;
  if (count < MIN_LEVELS) return undefined;
  let start = 0;
  for (let k = 1; k < count; k += 1) if (hist[levels[k]!]! > hist[levels[start]!]!) start = k;

  const index = new Int32Array(count); // earlier level of each point, counted from the start point
  const level = new Int32Array(count);
  let points = 0;
  let lo = LOWEST_GAIN;
  let hi = MAX_GAIN;
  const place = (i: number, s: number): boolean => {
    let l = lo;
    let h = hi;
    for (let n = 0; n < points; n += 1) {
      const d = Math.abs(i - index[n]!);
      const t = Math.abs(s - level[n]!);
      const below = (t - 1 - 2 * TIE) / d;
      const above = (t + 1 + 2 * TIE) / d;
      if (below > l) l = below;
      if (above < h) h = above;
    }
    if (h - l <= MIN_WIDTH) return false;
    index[points] = i;
    level[points] = s;
    points += 1;
    lo = l;
    hi = h;
    return true;
  };
  const follow = (from: number, to: number, direction: 1 | -1): boolean => {
    let at = 0;
    for (let k = from; k !== to; k += direction) {
      let placed = false;
      for (let step = 1; step <= MAX_STEP && !placed; step += 1) {
        placed = place(at + direction * step, levels[k]!);
        if (placed) at += direction * step;
      }
      if (!placed) return false;
    }
    return true;
  };
  place(0, levels[start]!);
  if (!follow(start + 1, count, 1) || !follow(start - 1, -1, -1)) return undefined;

  let first = 0;
  let last = 0;
  for (let n = 0; n < points; n += 1) {
    if (index[n]! < first) first = index[n]!;
    if (index[n]! > last) last = index[n]!;
  }
  // Levels left out between the lowest and highest used: none to speak of means no stretch.
  if (levels[count - 1]! - levels[0]! - (last - first) < MIN_GAPS) return undefined;

  for (const [stored, offset] of STORAGE) {
    if (lo < stored && stored < hi && statsOf(linearMap(stored, offset), hist) !== undefined) return undefined;
  }

  const gain = (lo + hi) / 2;
  let shiftLow = -Infinity;
  let shiftHigh = Infinity;
  for (let n = 0; n < points; n += 1) {
    const from = level[n]! - 0.5 - TIE - gain * index[n]!;
    const to = level[n]! + 0.5 + TIE - gain * index[n]!;
    if (from > shiftLow) shiftLow = from;
    if (to < shiftHigh) shiftHigh = to;
  }
  if (shiftHigh - shiftLow <= 0) return undefined;
  const shift = (shiftLow + shiftHigh) / 2; // level = round(gain * index + shift)

  // The offset. `origin` is the earlier level of the start point. Every whole number gives a map that fits the
  // samples equally (the earlier picture a little darker or lighter), so it is read: as a stretch about a listed
  // level when that fits to the sample, else placed as if about level 128.
  const about = (pivot: number, origin: number): number | undefined => {
    if (origin + first < 0 || origin + last > 255) return undefined;
    let l = lo;
    let h = hi;
    for (let n = 0; n < points; n += 1) {
      const x = origin + index[n]! - pivot;
      const s = level[n]!;
      if (x === 0) {
        if (pivot < s - 0.5 - TIE || pivot > s + 0.5 + TIE) return undefined;
        continue;
      }
      const a = (s - 0.5 - TIE - pivot) / x;
      const b = (s + 0.5 + TIE - pivot) / x;
      const from = x > 0 ? a : b;
      const to = x > 0 ? b : a;
      if (from > l) l = from;
      if (to < h) h = to;
    }
    return h - l > MIN_WIDTH ? (l + h) / 2 : undefined;
  };

  interface Reading {
    pivot: number;
    origin: number;
    gain: number;
    map: ToneMap;
    stats: Stats;
  }
  const readings: Reading[] = [];
  for (const pivot of PIVOTS) {
    const nearest = Math.round(pivot + (shift - pivot) / gain);
    for (const origin of [nearest, nearest - 1, nearest + 1]) {
      const fitted = about(pivot, origin);
      if (fitted === undefined) continue;
      const map = linearMap(fitted, pivot * (1 - fitted));
      const stats = statsOf(map, hist);
      if (stats === undefined || !thin(stats)) continue;
      readings.push({ pivot, origin, gain: fitted, map, stats });
      break;
    }
  }

  const times = (value: number): string => `x${value.toFixed(3)}`;
  const offsetCaveat =
    'The gain is measured. The offset is not in the samples: the same samples fit the same stretch with every earlier level a whole number of levels lower or higher (a darker or lighter earlier picture).';
  const chosen = readings[0];
  if (chosen !== undefined) {
    const other = readings.find((reading) => reading.origin !== chosen.origin);
    const kind =
      chosen.pivot === 0
        ? `tone: gain ${times(chosen.gain)} (brightness, exposure, levels or a channel gain)`
        : `tone: contrast ${times(chosen.gain)} about level ${chosen.pivot}`;
    const read =
      chosen.pivot === 0
        ? ' It is read as a plain gain, which fits to the sample; a levels stretch with a black point above 0 fits the same way and would put the earlier picture that much lighter.'
        : ` It is read as a stretch about level ${chosen.pivot}, which fits to the sample.`;
    const also =
      other === undefined
        ? ''
        : ` A ${other.pivot === 0 ? 'plain gain' : `stretch about level ${other.pivot}`} fits as well, with every earlier level ${Math.abs(other.origin - chosen.origin)} ${other.origin < chosen.origin ? 'lower' : 'higher'}.`;
    return build(channel, hist, chosen.map, chosen.stats, {
      family: 'linear',
      kind,
      gain: chosen.gain,
      offset: chosen.pivot * (1 - chosen.gain),
      caveat: offsetCaveat + read + also,
    });
  }

  const origin = Math.round(128 + (shift - 128) / gain);
  const offset = shift - gain * origin;
  const map = linearMap(gain, offset);
  const stats = statsOf(map, hist);
  if (stats === undefined || !thin(stats)) return undefined;
  return build(channel, hist, map, stats, {
    family: 'linear',
    kind: `tone: linear stretch ${times(gain)}, offset unknown`,
    gain,
    offset,
    caveat: offsetCaveat + ' No listed reading fits to the sample, so the earlier levels are placed as if the stretch were about level 128.',
  });
}

interface GammaEntry {
  label: string;
  g: number;
  map: ToneMap;
}

let gammaList: GammaEntry[] | undefined;

/** The listed exponents: 0.30 to 3.00 in steps of 0.01 without 1.00, each followed by its reciprocal. */
export function gammaFamily(): readonly GammaEntry[] {
  if (gammaList === undefined) {
    gammaList = [];
    for (let k = 30; k <= 300; k += 1) {
      if (k === 100) continue;
      const text = (k / 100).toFixed(2);
      gammaList.push({ label: text, g: k / 100, map: gammaMap(k / 100) });
      gammaList.push({ label: `1/${text}`, g: 100 / k, map: gammaMap(100 / k) });
    }
  }
  return gammaList;
}

/** The gamma family: of the listed exponents whose map can produce every used level, the one that explains the most empty levels. */
function gamma(channel: Channel, hist: Uint32Array): ChannelTone | undefined {
  let best: { entry: GammaEntry; stats: Stats } | undefined;
  let fits = 0;
  for (const entry of gammaFamily()) {
    const stats = statsOf(entry.map, hist);
    if (stats === undefined || !thin(stats)) continue;
    fits += 1;
    if (best === undefined || stats.proved > best.stats.proved) best = { entry, stats };
  }
  if (best === undefined) return undefined;
  return build(channel, hist, best.entry.map, best.stats, {
    family: 'gamma',
    kind: `tone: gamma ${best.entry.label}`,
    gamma: best.entry.g,
    caveat:
      `The exponent is the one of ${gammaFamily().length} listed (0.30 to 3.00 in steps of 0.01, and their reciprocals) whose map explains the most empty levels` +
      (fits > 1 ? `; ${fits} of them can produce every used level.` : '; no other can produce every used level.'),
  });
}

/** A tone map in one channel's histogram, or undefined. The linear family is tried first. */
export function findChannelTone(channel: Channel, hist: Uint32Array): ChannelTone | undefined {
  let samples = 0;
  for (let s = 0; s < 256; s += 1) samples += hist[s]!;
  if (samples < MIN_SAMPLES) return undefined;
  return linear(channel, hist) ?? gamma(channel, hist);
}

/** A map found in another channel, taken for this one when it fits here too (ADOPT_GAPS); else undefined. */
function adopt(channel: Channel, hist: Uint32Array, found: readonly ChannelTone[]): ChannelTone | undefined {
  for (const tone of found) {
    const stats = statsOf(tone.map, hist);
    if (stats === undefined || !thin(stats, ADOPT_GAPS)) continue;
    const { family, kind, caveat, gain, offset, gamma: exponent } = tone;
    return build(channel, hist, tone.map, stats, { family, kind, caveat, gain, offset, gamma: exponent });
  }
  return undefined;
}

// ---------- the whole raster ----------

export type ToneResult =
  | { state: 'found'; channels: ChannelTone[]; edits: EditFound[] }
  /** Looked, and no channel shows a listed map. */
  | { state: 'none'; why: string }
  /** Not looked: the raster cannot carry the trace, or would show one nobody's edit made. */
  | { state: 'not-looked'; why: string };

function list(names: readonly string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

function measureOf(tone: ChannelTone): string {
  const name = CHANNELS[tone.channel];
  const lost =
    tone.merged === 0
      ? `every sample has one earlier level`
      : tone.family === 'linear'
        ? `${tone.exact} samples have one earlier level; ${tone.merged} lie at 0 or 255 where the map clipped several, and are set to the nearest`
        : `${tone.exact} samples have one earlier level; ${tone.merged} lie on a level the curve merged from several, and are set to the middle one`;
  return (
    `${name}: all ${tone.samples} samples lie on levels this map can produce; from level ${tone.low} to ${tone.high} it can produce ` +
    `${tone.producible} levels, ${tone.used} are used, and the ${tone.gaps} it cannot produce are all empty ` +
    `(by accident in an unedited picture: about (${tone.producible}/${tone.producible + tone.gaps})^${tone.samples}, were its samples independent and spread evenly over those levels); ${lost}.`
  );
}

/**
 * The limit of the principle, said in every finding. It reads a photograph: a picture that somebody drew or a
 * program rendered with fewer steps than levels (a gradient of 100 steps from 0 to 255) has the levels of a stretch
 * and no edit behind them, and no arithmetic on the samples tells the two apart (test/W7.tone.test.ts).
 */
export const DRAWN =
  'This reads a photograph: a drawn or rendered picture with fewer steps than levels (a gradient, a chart) shows the same levels with no edit behind them.';

/** The edits a set of channel findings names: one for each different map, with the channels it was found in. */
export function toneEdits(channels: readonly ChannelTone[]): EditFound[] {
  const edits: EditFound[] = [];
  const kinds: string[] = [];
  for (const tone of channels) if (!kinds.includes(tone.kind)) kinds.push(tone.kind);
  for (const kind of kinds) {
    const same = channels.filter((tone) => tone.kind === kind);
    const names = same.map((tone) => CHANNELS[tone.channel]);
    edits.push({
      kind,
      where: `the whole picture, ${same.length === 3 ? 'every colour channel' : `the ${list(names)} channel${same.length > 1 ? 's' : ''}`}`,
      measure: [
        ...same.map(measureOf),
        same[0]!.caveat,
        DRAWN,
        'The samples do not say which software applied it.',
      ].join(' '),
    });
  }
  return edits;
}

/** Looks for a tone map in each colour channel of a raster. Reads the raster, never writes into it. */
export function findTone(raster: Raster): ToneResult {
  const pixels = raster.width * raster.height;
  if (pixels < MIN_SAMPLES) {
    return { state: 'not-looked', why: `the picture has ${pixels} pixels; below ${MIN_SAMPLES} levels are empty by accident` };
  }
  if (!opaque(raster)) {
    return { state: 'not-looked', why: 'the picture has pixels that are not fully opaque, and the decoder rounds the colour of such a pixel' };
  }
  if (!moreColoursThan(raster, PALETTE)) {
    return { state: 'not-looked', why: `the picture holds no more than ${PALETTE} colours, as a palette or a drawing does; its empty levels say nothing about a tone edit` };
  }
  const hists = histograms(raster);
  const found: ChannelTone[] = [];
  // One map for the channels it fits: a channel first takes a map already found, then looks for its own.
  for (const channel of [0, 1, 2] as const) {
    const tone = adopt(channel, hists[channel], found) ?? findChannelTone(channel, hists[channel]);
    if (tone !== undefined) found.push(tone);
  }
  // A channel before the first find gets its turn at the maps found after it.
  for (const channel of [0, 1, 2] as const) {
    if (found.some((tone) => tone.channel === channel)) continue;
    const tone = adopt(channel, hists[channel], found);
    if (tone !== undefined) found.push(tone);
  }
  const channels = [...found].sort((a, b) => a.channel - b.channel);
  if (channels.length === 0) {
    return {
      state: 'none',
      why: 'in no colour channel do the used levels lie only on the levels of a listed map (a stretch by a gain above 1, a gamma from the list) with the levels in between empty',
    };
  }
  return { state: 'found', channels, edits: toneEdits(channels) };
}

/** The raster with each found map undone, channel by channel. A new raster. */
export function reverseTone(raster: Raster, channels: readonly ChannelTone[]): Raster {
  const tables: (Uint8Array | undefined)[] = [undefined, undefined, undefined];
  for (const tone of channels) tables[tone.channel] = tone.inverse;
  return mapChannels(raster, tables);
}
