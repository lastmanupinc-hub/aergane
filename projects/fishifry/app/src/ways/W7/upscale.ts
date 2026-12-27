// Way W7, kind 9: an upscale by interpolation (a small picture made large: "digital zoom", a resize in an editor).
//
// The principle (W7 facts F-0001, "the thin range"): an upscale U takes a picture of n samples to one of N > n
// samples, so it can produce only 256^n of the 256^N pictures of the larger size. The model is Popescu & Farid's
// (2005): y = A x, A the resampling matrix; for an upscale A has full column rank, so the smaller picture is the
// least-squares solution. W7 solves for it, rounds it to 8 bits, upscales it again by the listed arithmetic, and says
// "found" only when the received picture comes back: every sample within one level, nearly all to the level, and
// the smaller picture has detail enough that this is no accident of a smooth picture.
//
// The listed family: the same factor both ways, 4, 3, 2 or 3/2; nearest, linear, cubic (Keys, a = -0.5 and a = -0.75);
// pixel centres at half positions (output pixel i reads the smaller picture at (i + 0.5) / factor - 0.5); edge pixels
// repeated; exact weights; one rounding at the end. A resizer with other arithmetic is not found.
//
// What comes back: the smaller picture. It is exact up to the rounding the upscale did; W7 does not make it large
// again (that would be the same interpolation, which adds nothing).

import type { EditFound, Raster } from '../../core/types.ts';
import { opaque } from './raster.ts';
import { TIE } from './tone.ts';

// ---------- the listed family ----------

export const KERNELS = ['nearest', 'linear', 'cubic a = -0.5', 'cubic a = -0.75'] as const;
export type Kernel = (typeof KERNELS)[number];

/** A factor as a fraction: the larger size is `up / down` times the smaller. */
export interface Factor {
  up: number;
  down: number;
  label: string;
}

/** Tried in this order: the larger factor first (an upscale by 4 is not read as one by 2 of a picture twice the size). */
export const FACTORS: readonly Factor[] = [
  { up: 4, down: 1, label: '4' },
  { up: 3, down: 1, label: '3' },
  { up: 2, down: 1, label: '2' },
  { up: 3, down: 2, label: '3/2' },
];

// ---------- thresholds, each with its reason ----------

/** The smaller picture has at least 32 x 32 pixels; below that there is too little to count. */
export const MIN_SMALLER = 32;
/** No sample of the received picture is further than this from the listed upscale of the smaller picture: its rounding (half a level) and the rounding of the smaller picture's own samples. */
export const TOLERANCE = 1;
/**
 * Of the samples, at least 98 in 100 equal the listed upscale to the level. A photograph that was never upscaled
 * carries sensor noise of a level or more and does not come near (it fails TOLERANCE long before); the few samples
 * left are where the smaller picture, settled in whole levels, is still one level off. Measured on true upscales:
 * 99.4 % at the least (linear by 3/2), 100 % for most (test/W7.upscale.test.ts).
 */
export const MIN_EQUAL = { equal: 98, of: 100 } as const;
/** A sample of the smaller picture counts as detail when it differs from the mean of its two neighbours, along a row or a column, by at least this many levels: an interpolation by another rule would then miss it by more than the tolerance. */
export const DETAIL = 4;
/** At least 1 in 16 samples of the smaller picture are detail, and at least 256. A smooth picture (a sky, a gradient, a picture out of focus) is the upscale of its own smaller copy to within rounding, with no edit behind it; W7 does not look at one. */
export const MIN_DETAIL = { share: 16, count: 256 } as const;
/** A candidate is first tried on a window of this many smaller pixels a side at the centre, and compared this many smaller pixels inside the window (the cut edge disturbs the solution near it). */
const WINDOW = 64;
const MARGIN = 8;
/** A window or picture with a sample this far outside its band after the plain least-squares fit is no listed upscale; a true one stays well inside (measured: test/W7.upscale.test.ts). */
const NEAR = 1.5;
/** Sweeps of the last step in whole levels (see settle). */
const SWEEPS = 8;
/** A value this little outside its band counts as inside while the solution is moved. */
const BAND_SLACK = 1e-9;

// ---------- the resampling matrix of one direction ----------

/** For each output sample, `count` input indices and weights. */
export interface Taps {
  out: number;
  in: number;
  count: number;
  index: Int32Array;
  weight: Float64Array;
}

function keys(t: number, a: number): number {
  const x = Math.abs(t);
  if (x <= 1) return ((a + 2) * x - (a + 3)) * x * x + 1;
  if (x < 2) return ((a * x - 5 * a) * x + 8 * a) * x - 4 * a;
  return 0;
}

/** The resampling matrix from `size` samples to `size * up / down`: row i holds the weights of output sample i. */
export function taps(size: number, factor: Factor, kernel: Kernel): Taps {
  const out = (size * factor.up) / factor.down;
  const count = kernel === 'nearest' ? 1 : kernel === 'linear' ? 2 : 4;
  const index = new Int32Array(out * count);
  const weight = new Float64Array(out * count);
  const clamp = (i: number): number => (i < 0 ? 0 : i > size - 1 ? size - 1 : i);
  for (let i = 0; i < out; i += 1) {
    // centre = (i + 0.5) * down / up - 0.5, kept as a fraction over 2 * up
    const numerator = (2 * i + 1) * factor.down - factor.up;
    const denominator = 2 * factor.up;
    const base = Math.floor(numerator / denominator);
    const t = (numerator - base * denominator) / denominator;
    const at = i * count;
    if (kernel === 'nearest') {
      index[at] = clamp(Math.floor(((2 * i + 1) * factor.down) / denominator));
      weight[at] = 1;
    } else if (kernel === 'linear') {
      index[at] = clamp(base);
      weight[at] = 1 - t;
      index[at + 1] = clamp(base + 1);
      weight[at + 1] = t;
    } else {
      const a = kernel === 'cubic a = -0.5' ? -0.5 : -0.75;
      for (let k = 0; k < 4; k += 1) {
        index[at + k] = clamp(base - 1 + k);
        weight[at + k] = keys(t - (k - 1), a);
      }
    }
  }
  return { out, in: size, count, index, weight };
}

/** The least-squares solver of one direction: the Cholesky factor of A'A, which is banded. */
interface Solver {
  taps: Taps;
  band: number;
  /** Row i holds L[i][i - band .. i]. */
  lower: Float64Array;
}

function solver(t: Taps): Solver | undefined {
  const n = t.in;
  const band = t.count === 1 ? 0 : t.count === 2 ? 1 : 3;
  const stride = band + 1;
  const g = new Float64Array(n * stride); // g[i][i - j] for j <= i
  for (let i = 0; i < t.out; i += 1) {
    const at = i * t.count;
    for (let p = 0; p < t.count; p += 1) {
      for (let q = 0; q < t.count; q += 1) {
        const d = t.index[at + p]! - t.index[at + q]!;
        if (d >= 0 && d <= band) g[t.index[at + p]! * stride + d]! += t.weight[at + p]! * t.weight[at + q]!;
      }
    }
  }
  for (let i = 0; i < n; i += 1) {
    for (let d = Math.min(band, i); d >= 0; d -= 1) {
      const j = i - d;
      let sum = g[i * stride + d]!;
      for (let k = Math.max(0, i - band); k < j; k += 1) sum -= g[i * stride + (i - k)]! * g[j * stride + (j - k)]!;
      if (d === 0) {
        if (!(sum > 1e-12)) return undefined; // not of full rank: no smaller picture is determined
        g[i * stride] = Math.sqrt(sum);
      } else {
        g[i * stride + d] = sum / g[j * stride]!;
      }
    }
  }
  return { taps: t, band, lower: g };
}

/** Solves A'A z = b in place (b of length `in`). */
function solve(s: Solver, b: Float64Array): void {
  const n = s.taps.in;
  const stride = s.band + 1;
  const l = s.lower;
  for (let i = 0; i < n; i += 1) {
    let sum = b[i]!;
    for (let k = Math.max(0, i - s.band); k < i; k += 1) sum -= l[i * stride + (i - k)]! * b[k]!;
    b[i] = sum / l[i * stride]!;
  }
  for (let i = n - 1; i >= 0; i -= 1) {
    let sum = b[i]!;
    for (let k = i + 1; k <= Math.min(n - 1, i + s.band); k += 1) sum -= l[k * stride + (k - i)]! * b[k]!;
    b[i] = sum / l[i * stride]!;
  }
}

/** A plane of samples, rows top to bottom. */
interface Plane {
  width: number;
  height: number;
  data: Float64Array;
}

/** The larger plane A_y X A_x' of a smaller plane X, before rounding. */
function enlarge(small: Plane, across: Taps, down: Taps): Plane {
  const rows = new Float64Array(small.height * across.out);
  for (let y = 0; y < small.height; y += 1) {
    for (let i = 0; i < across.out; i += 1) {
      let sum = 0;
      for (let k = 0; k < across.count; k += 1) sum += across.weight[i * across.count + k]! * small.data[y * small.width + across.index[i * across.count + k]!]!;
      rows[y * across.out + i] = sum;
    }
  }
  const data = new Float64Array(down.out * across.out);
  for (let i = 0; i < down.out; i += 1) {
    for (let k = 0; k < down.count; k += 1) {
      const w = down.weight[i * down.count + k]!;
      const from = down.index[i * down.count + k]! * across.out;
      const to = i * across.out;
      for (let x = 0; x < across.out; x += 1) data[to + x]! += w * rows[from + x]!;
    }
  }
  return { width: across.out, height: down.out, data };
}

/** The least-squares smaller plane of a larger plane: X = A_y^+ Y (A_x^+)'. */
function shrink(large: Plane, across: Solver, down: Solver): Plane {
  const ta = across.taps;
  const td = down.taps;
  const rows = new Float64Array(large.height * ta.in);
  const b = new Float64Array(ta.in);
  for (let y = 0; y < large.height; y += 1) {
    b.fill(0);
    for (let i = 0; i < ta.out; i += 1) {
      const v = large.data[y * large.width + i]!;
      for (let k = 0; k < ta.count; k += 1) b[ta.index[i * ta.count + k]!]! += ta.weight[i * ta.count + k]! * v;
    }
    solve(across, b);
    rows.set(b, y * ta.in);
  }
  const data = new Float64Array(td.in * ta.in);
  const c = new Float64Array(td.in);
  for (let x = 0; x < ta.in; x += 1) {
    c.fill(0);
    for (let i = 0; i < td.out; i += 1) {
      const v = rows[i * ta.in + x]!;
      for (let k = 0; k < td.count; k += 1) c[td.index[i * td.count + k]!]! += td.weight[i * td.count + k]! * v;
    }
    solve(down, c);
    for (let y = 0; y < td.in; y += 1) data[y * ta.in + x] = c[y]!;
  }
  return { width: ta.in, height: td.in, data };
}

// ---------- one candidate against one picture ----------

/** How the received samples lie against the listed upscale of the smaller picture. */
export interface Fit {
  /** Colour samples compared. */
  samples: number;
  /** Of them, equal to the level (a value within TIE of halfway counts for both levels). */
  equal: number;
  /** The largest distance, in levels. */
  largest: number;
  /** Samples of the smaller picture, and those that are detail (DETAIL). */
  smallerSamples: number;
  detail: number;
}

/** Distance in levels between a received level and the value the upscale gives before rounding. */
function distance(level: number, value: number): number {
  const v = value < 0 ? 0 : value > 255 ? 255 : value;
  const lower = Math.floor(v + 0.5 - TIE);
  const upper = Math.floor(v + 0.5 + TIE);
  return level < lower ? lower - level : level > upper ? level - upper : 0;
}

interface Candidate {
  factor: Factor;
  kernel: Kernel;
}

/** How far a value before rounding lies outside the band of values that round to `level` (0 inside, and within TIE of its ends; signed). Levels 0 and 255 also hold what was clipped. */
function outside(level: number, value: number): number {
  const d = level - value;
  if (d > 0.5 + TIE) return level === 255 ? 0 : d - 0.5;
  if (d < -0.5 - TIE) return level === 0 ? 0 : d + 0.5;
  return 0;
}

/** For each input sample of a direction, the output samples it weighs on. */
interface Reach {
  start: Int32Array;
  out: Int32Array;
  weight: Float64Array;
}

function reach(t: Taps): Reach {
  const start = new Int32Array(t.in + 1);
  for (let n = 0; n < t.index.length; n += 1) start[t.index[n]! + 1]! += 1;
  for (let j = 0; j < t.in; j += 1) start[j + 1]! += start[j]!;
  const fill = new Int32Array(t.in);
  const out = new Int32Array(t.index.length);
  const weight = new Float64Array(t.index.length);
  for (let i = 0; i < t.out; i += 1) {
    for (let k = 0; k < t.count; k += 1) {
      const j = t.index[i * t.count + k]!;
      out[start[j]! + fill[j]!] = i;
      weight[start[j]! + fill[j]!] = t.weight[i * t.count + k]!;
      fill[j]! += 1;
    }
  }
  return { start, out, weight };
}

/**
 * The last step in whole levels. Where the upscale of the rounded smaller plane still leaves a received sample
 * outside its band, each smaller sample that weighs on it is tried one level lower and one level higher, in row
 * order, and the change is kept when it brings the samples it weighs on closer to their bands. SWEEPS times at most.
 * `again` (the upscale before rounding) and `small` are updated in place.
 */
function settle(large: Plane, again: Plane, small: Uint8ClampedArray, across: Taps, down: Taps): void {
  const rx = reach(across);
  const ry = reach(down);
  const w = across.in;
  const h = down.in;
  const width = across.out;
  const cost = (sx: number, sy: number, delta: number): number => {
    let sum = 0;
    for (let a = ry.start[sy]!; a < ry.start[sy + 1]!; a += 1) {
      const row = ry.out[a]! * width;
      const wy = ry.weight[a]! * delta;
      for (let b = rx.start[sx]!; b < rx.start[sx + 1]!; b += 1) {
        const at = row + rx.out[b]!;
        sum += Math.abs(outside(large.data[at]!, again.data[at]! + wy * rx.weight[b]!));
      }
    }
    return sum;
  };
  const marked = new Uint8Array(w * h);
  for (let sweep = 0; sweep < SWEEPS; sweep += 1) {
    marked.fill(0);
    let any = false;
    for (let j = 0; j < down.out; j += 1) {
      for (let i = 0; i < width; i += 1) {
        if (outside(large.data[j * width + i]!, again.data[j * width + i]!) === 0) continue;
        any = true;
        for (let a = 0; a < down.count; a += 1) for (let b = 0; b < across.count; b += 1) marked[down.index[j * down.count + a]! * w + across.index[i * across.count + b]!] = 1;
      }
    }
    if (!any) return;
    let changed = false;
    for (let sy = 0; sy < h; sy += 1) {
      for (let sx = 0; sx < w; sx += 1) {
        if (marked[sy * w + sx] === 0) continue;
        const now = cost(sx, sy, 0);
        if (now === 0) continue;
        const level = small[sy * w + sx]!;
        const lower = level > 0 ? cost(sx, sy, -1) : Infinity;
        const higher = level < 255 ? cost(sx, sy, 1) : Infinity;
        const delta = lower < higher ? -1 : 1;
        if (Math.min(lower, higher) >= now - BAND_SLACK) continue;
        small[sy * w + sx] = level + delta;
        for (let a = ry.start[sy]!; a < ry.start[sy + 1]!; a += 1) {
          for (let b = rx.start[sx]!; b < rx.start[sx + 1]!; b += 1) again.data[ry.out[a]! * width + rx.out[b]!]! += delta * ry.weight[a]! * rx.weight[b]!;
        }
        changed = true;
      }
    }
    if (!changed) return;
  }
}

/**
 * One channel of a window of the raster (origin and size in received pixels) against a candidate: the smaller plane
 * rounded to 8 bits, and how the window's samples lie against its upscale `inside` received pixels from the cut.
 * Undefined as soon as the window is plainly no upscale (a sample further than NEAR from the least-squares fit).
 *
 * The smaller picture has whole levels, and the upscale rounded once more; so the received samples say only that
 * each value before rounding lay within half a level. The least-squares solution is rounded to whole levels and
 * then settled level by level against those bands (settle).
 */
function fitChannel(
  raster: Raster,
  channel: number,
  left: number,
  top: number,
  width: number,
  height: number,
  across: Solver,
  down: Solver,
  inside: number,
): { small: Uint8ClampedArray; samples: number; equal: number; largest: number } | undefined {
  const large: Plane = { width, height, data: new Float64Array(width * height) };
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) large.data[y * width + x] = raster.data[((top + y) * raster.width + left + x) * 4 + channel]!;
  }
  const solution = shrink(large, across, down);
  let again = enlarge(solution, across.taps, down.taps);
  for (let y = inside; y < height - inside; y += 1) {
    for (let x = inside; x < width - inside; x += 1) {
      if (Math.abs(outside(large.data[y * width + x]!, again.data[y * width + x]!)) > NEAR) return undefined;
    }
  }
  // A window stops here: its cut edge keeps the samples near it from fitting, so it is only asked whether it is near.
  if (inside > 0) return { small: new Uint8ClampedArray(0), samples: 0, equal: 0, largest: 0 };
  const small = new Uint8ClampedArray(solution.data.length);
  for (let i = 0; i < small.length; i += 1) {
    const v = solution.data[i]!;
    small[i] = v < 0 ? 0 : v > 255 ? 255 : Math.floor(v + 0.5);
    solution.data[i] = small[i]!;
  }
  again = enlarge(solution, across.taps, down.taps);
  settle(large, again, small, across.taps, down.taps);
  let samples = 0;
  let equal = 0;
  let largest = 0;
  for (let y = inside; y < height - inside; y += 1) {
    for (let x = inside; x < width - inside; x += 1) {
      const d = distance(large.data[y * width + x]!, again.data[y * width + x]!);
      samples += 1;
      if (d === 0) equal += 1;
      if (d > largest) largest = d;
    }
  }
  return { small, samples, equal, largest };
}

/** Samples of a smaller plane that differ from the mean of their two neighbours, along a row or a column, by DETAIL or more. */
function detailOf(small: Uint8ClampedArray, width: number, height: number): number {
  let count = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const v = 2 * small[y * width + x]!;
      const row = x > 0 && x < width - 1 ? Math.abs(v - small[y * width + x - 1]! - small[y * width + x + 1]!) : 0;
      const column = y > 0 && y < height - 1 ? Math.abs(v - small[(y - 1) * width + x]! - small[(y + 1) * width + x]!) : 0;
      if (row >= 2 * DETAIL || column >= 2 * DETAIL) count += 1;
    }
  }
  return count;
}

const passes = (fit: { samples: number; equal: number; largest: number }): boolean =>
  fit.largest <= TOLERANCE && fit.equal * MIN_EQUAL.of >= fit.samples * MIN_EQUAL.equal;

/** What was found: the candidate, the smaller picture and how the received picture lies against its upscale. */
export interface UpscaleFound {
  factor: Factor;
  kernel: Kernel;
  smaller: Raster;
  fit: Fit;
}

/** One candidate against the whole raster; undefined when the raster is not its upscale. */
export function fitUpscale(raster: Raster, factor: Factor, kernel: Kernel): UpscaleFound | undefined {
  const { width, height } = raster;
  if (width % factor.up !== 0 || height % factor.up !== 0) return undefined;
  const w = (width * factor.down) / factor.up;
  const h = (height * factor.down) / factor.up;
  if (w < MIN_SMALLER || h < MIN_SMALLER) return undefined;

  // First a window at the centre: most candidates end here.
  if (w > WINDOW + 2 * MARGIN && h > WINDOW + 2 * MARGIN) {
    const side = Math.floor(WINDOW / factor.down) * factor.down; // a whole number of periods
    const left = Math.floor((w - side) / 2 / factor.down) * factor.up;
    const top = Math.floor((h - side) / 2 / factor.down) * factor.up;
    const one = solver(taps(side, factor, kernel));
    if (one === undefined) return undefined;
    const inside = (MARGIN * factor.up) / factor.down;
    for (let c = 0; c < 3; c += 1) {
      const fit = fitChannel(raster, c, left, top, one.taps.out, one.taps.out, one, one, inside);
      if (fit === undefined || fit.largest > TOLERANCE) return undefined;
    }
  }

  const across = solver(taps(w, factor, kernel));
  const down = w === h ? across : solver(taps(h, factor, kernel));
  if (across === undefined || down === undefined) return undefined;
  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  const total: Fit = { samples: 0, equal: 0, largest: 0, smallerSamples: 3 * w * h, detail: 0 };
  for (let c = 0; c < 3; c += 1) {
    const fit = fitChannel(raster, c, 0, 0, width, height, across, down, 0);
    if (fit === undefined || fit.largest > TOLERANCE) return undefined;
    total.samples += fit.samples;
    total.equal += fit.equal;
    if (fit.largest > total.largest) total.largest = fit.largest;
    total.detail += detailOf(fit.small, w, h);
    for (let i = 0; i < w * h; i += 1) data[i * 4 + c] = fit.small[i]!;
  }
  if (!passes(total)) return undefined;
  return { factor, kernel, smaller: { width: w, height: h, data }, fit: total };
}

// ---------- the whole raster ----------

export type UpscaleResult =
  | { state: 'found'; found: UpscaleFound; edits: EditFound[] }
  /** Looked, and the raster is the upscale of no smaller picture by a listed rule. */
  | { state: 'none'; why: string }
  /** Not looked: the raster cannot carry the trace, or would show one nobody's edit made. */
  | { state: 'not-looked'; why: string };

/**
 * The limit of the principle, said in every finding. It says the picture was made larger, not who did it or why:
 * a phone's digital zoom, a screenshot of a small picture and an app's resize write the same samples.
 */
export const ZOOM =
  'The samples say the picture was made larger by interpolation, not who did it: a camera\'s digital zoom, an app that enlarges what it saves and an editor\'s resize write the same samples. A smooth picture with no detail fits any such rule by itself; this one was read because its smaller picture has detail.';

const ENOUGH = (fit: Fit): boolean => fit.detail >= MIN_DETAIL.count && fit.detail * MIN_DETAIL.share >= fit.smallerSamples;

function editOf(found: UpscaleFound, raster: Raster): EditFound {
  const { factor, kernel, smaller, fit } = found;
  const off = fit.samples - fit.equal;
  return {
    kind: `upscale: made larger ${factor.label} times by ${kernel} interpolation`,
    where: 'the whole picture, every colour channel',
    measure:
      `The received picture of ${raster.width} x ${raster.height} pixels is the ${kernel} upscale of a picture of ${smaller.width} x ${smaller.height}: ` +
      `of its ${fit.samples} colour samples, ${fit.equal} equal that upscale to the level and ${off === 0 ? 'none is' : `${off} are`} one level off (none further). ` +
      `The smaller picture has ${fit.smallerSamples} samples, so of all pictures of the received size about 1 in 256^${fit.samples - fit.smallerSamples} is such an upscale. ` +
      `${fit.detail} samples of the smaller picture differ from the mean of their neighbours by ${DETAIL} levels or more. ` +
      `The smaller picture is the least-squares solution rounded to 8 bits; it is exact up to the rounding the upscale did. ` +
      ZOOM,
  };
}

/** Looks for a listed upscale of the whole raster. Reads the raster, never writes into it. */
export function findUpscale(raster: Raster): UpscaleResult {
  const { width, height } = raster;
  const sizes = FACTORS.filter((f) => width % f.up === 0 && height % f.up === 0 && (Math.min(width, height) * f.down) / f.up >= MIN_SMALLER);
  if (sizes.length === 0) {
    return { state: 'not-looked', why: `a picture of ${width} x ${height} pixels is not ${FACTORS.map((f) => f.label).join(', ')} times a smaller picture of at least ${MIN_SMALLER} x ${MIN_SMALLER}` };
  }
  if (!opaque(raster)) {
    return { state: 'not-looked', why: 'the picture has pixels that are not fully opaque, and the decoder rounds the colour of such a pixel' };
  }
  let smooth: UpscaleFound | undefined;
  for (const factor of sizes) {
    let best: UpscaleFound | undefined;
    for (const kernel of KERNELS) {
      const found = fitUpscale(raster, factor, kernel);
      if (found !== undefined && (best === undefined || found.fit.equal > best.fit.equal)) best = found;
    }
    if (best === undefined) continue;
    if (ENOUGH(best.fit)) return { state: 'found', found: best, edits: [editOf(best, raster)] };
    smooth = smooth ?? best;
  }
  if (smooth !== undefined) {
    return {
      state: 'not-looked',
      why: `the picture is smooth: it equals the ${smooth.kernel} upscale of its own smaller copy (${smooth.factor.label} times) to the rounding, but that copy has ${smooth.fit.detail} samples of detail in ${smooth.fit.smallerSamples}, too few to tell an upscale from a picture with nothing fine in it`,
    };
  }
  return {
    state: 'none',
    why: `the picture is not the upscale of a smaller picture by a listed rule (${FACTORS.map((f) => f.label).join(', ')} times; ${KERNELS.join(', ')}) to within ${TOLERANCE} level at every sample`,
  };
}

/** The picture before the upscale: the smaller picture that was found. */
export function reverseUpscale(found: UpscaleFound): Raster {
  return found.smaller;
}
