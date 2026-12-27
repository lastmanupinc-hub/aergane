// Reads what a DNG's own directories say about its main image, and decides whether the fixed pipeline can develop it.
// Tag numbers: TIFF 6.0 baseline, TIFF/EP (33421, 33422), DNG (50706 and up) as Android's DNG writer defines them (facts.md).

import type { MediaInput } from '../../core/types.ts';
import { type Entry, type Ifd, Malformed, type Tiff, numbers, readTiff, text } from './tiff.ts';
import { D50, IDENTITY, type Mat, XYZ_D50_TO_SRGB, type Vec, adapt, apply, diag, inverse, mul, whiteXyz } from './color.ts';

export interface RawImage {
  width: number;
  height: number;
  bits: number;
  /** Strips or tiles of uncompressed samples. */
  layout: { tiles: boolean; offsets: number[]; counts: number[]; unitWidth: number; unitRows: number };
  little: boolean;
  /** Camera colour plane (0, 1, 2: red, green, blue unless CFAPlaneColor says otherwise) at [row % 2][col % 2] of the active area, as row * 2 + col. */
  color: number[];
  blackDim: [number, number];
  black: number[];
  blackH: number[] | null;
  blackV: number[] | null;
  white: number;
  table: number[] | null;
  active: { top: number; left: number; width: number; height: number };
  /** Relative to the active area. */
  crop: { x: number; y: number; width: number; height: number };
  orientation: number;
  /** The camera's values for a neutral patch, largest = 1. */
  neutral: Vec;
  /** White-balanced camera values (camera / neutral) to linear sRGB. */
  toSrgb: Mat;
}

export type Reading =
  | { kind: 'not-dng' }
  | { kind: 'mosaic'; raw: RawImage; evidence: string[]; pipeline: string[] }
  | { kind: 'linear'; evidence: string[]; apple: boolean }
  | { kind: 'unreadable-by-fishifry'; reason: string; evidence: string[] }
  | { kind: 'undecided'; reason: string; evidence: string[] };

const DAYLIGHT = [21, 20, 22, 23, 1, 9, 10, 11, 4];
const COLOUR_NAME = ['red', 'green', 'blue'];

function fmt(values: number[], digits = 4): string {
  return values.map((v) => (Number.isInteger(v) ? String(v) : v.toFixed(digits))).join(' ');
}

export async function readDng(input: MediaInput): Promise<Reading> {
  const tiff: Tiff = await readTiff(input);
  const ifd0 = tiff.ifds[0]!;
  const versionEntry = ifd0.entries.get(50706);
  if (!versionEntry) return { kind: 'not-dng' };

  const get = async (ifd: Ifd, tag: number): Promise<number[] | undefined> => {
    const entry: Entry | undefined = ifd.entries.get(tag);
    return entry ? numbers(input, tiff, entry) : undefined;
  };
  const one = async (ifd: Ifd, tag: number, fallback: number): Promise<number> => (await get(ifd, tag))?.[0] ?? fallback;

  // The main image: NewSubFileType 0 with a raw photometric interpretation (32803 mosaic, 34892 demosaiced).
  let main: Ifd | undefined;
  let photometric = 0;
  let previews = 0;
  for (const ifd of tiff.ifds) {
    const subfile = await one(ifd, 254, 0);
    const p = await one(ifd, 262, -1);
    if ((subfile & 1) === 1) previews++;
    else if (!main && (p === 32803 || p === 34892)) {
      main = ifd;
      photometric = p;
    } else if (main && photometric === 34892 && p === 32803) {
      main = ifd;
      photometric = p;
    }
  }

  const make = await text(input, tiff, ifd0.entries.get(271));
  const model = await text(input, tiff, ifd0.entries.get(272));
  const software = await text(input, tiff, ifd0.entries.get(305));
  const evidence: string[] = [`DNGVersion ${fmt(await numbers(input, tiff, versionEntry)).replace(/ /g, '.')} in the first directory`];
  if (make || model) evidence.push(`camera named by the file: ${[make, model].filter(Boolean).join(' ')}`);
  if (software) evidence.push(`software named by the file: ${software}`);
  evidence.push(
    previews > 0
      ? `rendered previews in the file: ${previews} (NewSubFileType bit 0 set: a reduced-resolution version of the main image)`
      : 'rendered previews in the file: none',
  );

  if (!main) {
    return { kind: 'undecided', reason: 'no directory marks a main image with a raw photometric interpretation (32803 or 34892)', evidence };
  }
  if (photometric === 34892) {
    evidence.push('main image: PhotometricInterpretation 34892 (LinearRaw), NewSubFileType 0');
    return { kind: 'linear', evidence, apple: /apple/i.test(make) };
  }
  evidence.push('main image: PhotometricInterpretation 32803 (colour filter array), NewSubFileType 0');

  const tag = (t: number) => get(main!, t);
  const shared = async (t: number) => (await get(main!, t)) ?? (await get(ifd0, t));
  const unreadable = (reason: string): Reading => ({ kind: 'unreadable-by-fishifry', reason, evidence });

  const width = await one(main, 256, 0);
  const height = await one(main, 257, 0);
  if (width < 2 || height < 2) throw new Malformed(`main image is ${width} by ${height}`);
  if (width * height > 1 << 27) return unreadable(`a main image of ${width} by ${height} samples is more than this pipeline holds in memory`);

  const compression = await one(main, 259, 1);
  if (compression !== 1) return unreadable(`its samples are compressed (Compression ${compression}); this pipeline reads uncompressed samples only`);
  if ((await one(main, 277, 1)) !== 1) return unreadable('more than one sample per pixel in a colour filter array image');
  const bits = await one(main, 258, 1);
  if (bits < 8 || bits > 16) return unreadable(`${bits} bits per sample`);

  const dim = (await tag(33421)) ?? [];
  if (dim[0] !== 2 || dim[1] !== 2) return unreadable(`a colour filter pattern of ${dim[0]} by ${dim[1]} (only 2 by 2 is read)`);
  if ((await one(main, 50711, 1)) !== 1) return unreadable('a colour filter layout that is not rectangular (CFALayout is not 1)');
  const pattern = (await tag(33422)) ?? [];
  const planes = (await tag(50710)) ?? [0, 1, 2];
  if (pattern.length !== 4) throw new Malformed('CFAPattern does not hold four colours');
  if (planes.length !== 3 || [0, 1, 2].some((c) => !planes.includes(c))) return unreadable(`colour planes ${fmt(planes)} (only red, green, blue are read)`);
  if (pattern.some((c) => c < 0 || c > 2) || [0, 1, 2].some((c) => !pattern.includes(c))) {
    return unreadable(`a colour filter pattern with colours ${fmt(pattern)} (red, green and blue must each appear)`);
  }
  evidence.push(`colour filter pattern (2 by 2): ${pattern.map((c) => COLOUR_NAME[c]).join(', ')}`);

  // Layout.
  const tileWidth = await one(main, 322, 0);
  let layout: RawImage['layout'];
  if (tileWidth > 0) {
    const tileLength = await one(main, 323, 0);
    const offsets = (await tag(324)) ?? [];
    const counts = (await tag(325)) ?? [];
    const expected = Math.ceil(width / tileWidth) * Math.ceil(height / Math.max(1, tileLength));
    if (tileLength < 1 || offsets.length !== expected || counts.length !== expected) throw new Malformed('tile tables do not match the image size');
    layout = { tiles: true, offsets, counts, unitWidth: tileWidth, unitRows: tileLength };
  } else {
    const offsets = (await tag(273)) ?? [];
    const counts = (await tag(279)) ?? [];
    const rows = Math.min(await one(main, 278, height), height);
    if (rows < 1 || offsets.length !== Math.ceil(height / rows) || counts.length !== offsets.length) throw new Malformed('strip tables do not match the image size');
    layout = { tiles: false, offsets, counts, unitWidth: width, unitRows: rows };
  }

  // Active area, crop, orientation.
  const area = (await tag(50829)) ?? [0, 0, height, width];
  const [top, left, bottom, right] = area as [number, number, number, number];
  if (area.length !== 4 || top < 0 || left < 0 || bottom > height || right > width || bottom - top < 2 || right - left < 2) throw new Malformed(`ActiveArea ${fmt(area)} does not fit the image`);
  if (top % 2 !== 0 || left % 2 !== 0) {
    return {
      kind: 'undecided',
      reason:
        `ActiveArea starts at row ${top}, column ${left}, an odd position. Whether the colour pattern is counted from the image corner or from the ` +
        'active area then changes every colour, and the DNG specification that settles it could not be read (Adobe\'s page refused the request)',
      evidence,
    };
  }
  const active = { top, left, width: right - left, height: bottom - top };
  const origin = (await tag(50719)) ?? [0, 0];
  const size = (await tag(50720)) ?? [active.width, active.height];
  const crop = { x: origin[0]!, y: origin[1]!, width: size[0]!, height: size[1]! };
  if (![crop.x, crop.y, crop.width, crop.height].every(Number.isInteger)) return unreadable(`a default crop at fractions of a pixel (${fmt([crop.x, crop.y, crop.width, crop.height])})`);
  if (crop.x < 0 || crop.y < 0 || crop.width < 1 || crop.height < 1 || crop.x + crop.width > active.width || crop.y + crop.height > active.height) {
    throw new Malformed('the default crop does not fit the active area');
  }
  const orientation = (await get(ifd0, 274))?.[0] ?? (await one(main, 274, 1));
  if (orientation < 1 || orientation > 8) throw new Malformed(`Orientation ${orientation}`);

  // Levels.
  const blackDim = ((await tag(50713)) ?? [1, 1]) as [number, number];
  if (!((blackDim[0] === 1 && blackDim[1] === 1) || (blackDim[0] === 2 && blackDim[1] === 2))) return unreadable(`a black level pattern of ${fmt(blackDim)}`);
  const black = (await tag(50714)) ?? new Array<number>(blackDim[0] * blackDim[1]).fill(0);
  if (black.length !== blackDim[0] * blackDim[1] || black.some((b) => !Number.isFinite(b))) throw new Malformed('BlackLevel does not match BlackLevelRepeatDim');
  const blackH = (await tag(50715)) ?? null;
  const blackV = (await tag(50716)) ?? null;
  if ((blackH && blackH.length !== active.width) || (blackV && blackV.length !== active.height)) throw new Malformed('black level deltas do not match the active area');
  const table = (await tag(50712)) ?? null;
  const whiteEntry = await tag(50717);
  if (!whiteEntry && table) return unreadable('a LinearizationTable without a WhiteLevel');
  const white = whiteEntry?.[0] ?? (1 << bits) - 1;
  if (!(white > Math.max(...black))) throw new Malformed(`WhiteLevel ${white} is not above BlackLevel ${fmt(black)}`);
  evidence.push(`levels: black ${fmt(black)}, white ${white}, ${bits} bits per sample${table ? `, linearization table of ${table.length} entries` : ''}`);

  // Colour: which calibration, then the matrix from white-balanced camera values to linear sRGB.
  const cm1 = await shared(50721);
  const cm2 = await shared(50722);
  if (!cm1 || cm1.length !== 9) return unreadable('no 3 by 3 ColorMatrix1: the file does not say how its camera colours relate to CIE XYZ');
  const ill1 = (await shared(50778))?.[0] ?? 0;
  const ill2 = (await shared(50779))?.[0] ?? 0;
  let pick = 1;
  if (cm2 && cm2.length === 9) {
    const rank = (code: number) => (DAYLIGHT.includes(code) ? DAYLIGHT.indexOf(code) : DAYLIGHT.length);
    if (rank(ill2) < rank(ill1)) pick = 2;
  }
  const cm = pick === 1 ? cm1 : cm2!;
  const fm = await shared(pick === 1 ? 50964 : 50965);
  const cc = (await shared(pick === 1 ? 50723 : 50724)) ?? IDENTITY;
  const ab = await shared(50727);
  if (cc.length !== 9 || (ab && ab.length !== 3) || (fm && fm.length !== 9)) return unreadable('colour calibration tags that are not 3 by 3');
  const abcc = mul(ab ? diag(ab) : IDENTITY, cc);
  const xyzToCamera = mul(abcc, cm);

  let neutral = await shared(50728);
  let whiteSource = 'AsShotNeutral';
  if (!neutral) {
    const xy = await shared(50729);
    if (!xy || xy.length !== 2 || !(xy[1]! > 0)) return unreadable('no AsShotNeutral or AsShotWhiteXY: the file names no white point to balance by');
    neutral = apply(xyzToCamera, whiteXyz(xy[0]!, xy[1]!));
    whiteSource = 'AsShotWhiteXY';
  }
  if (neutral.length !== 3 || neutral.some((n) => !(n > 0) || !Number.isFinite(n))) throw new Malformed(`white point ${fmt(neutral)}`);
  const largest = Math.max(...neutral);
  neutral = neutral.map((n) => n / largest);

  let toSrgb: Mat;
  let via: string;
  if (fm) {
    const reference = apply(inverse(abcc), neutral);
    toSrgb = mul(XYZ_D50_TO_SRGB, mul(mul(fm, diag(reference.map((r) => 1 / r))), mul(inverse(abcc), diag(neutral))));
    via = `ForwardMatrix${pick}`;
  } else {
    const cameraToXyz = inverse(xyzToCamera);
    toSrgb = mul(XYZ_D50_TO_SRGB, mul(adapt(apply(cameraToXyz, neutral), D50), mul(cameraToXyz, diag(neutral))));
    via = `inverse of ColorMatrix${pick}, then Bradford adaptation of the file's white to D50`;
  }
  if (toSrgb.some((v) => !Number.isFinite(v))) throw new Malformed('the colour tags give no finite transform');

  // What the file itself declares about processing, and what this pipeline leaves out.
  const noise = (await tag(50935))?.[0];
  if (noise !== undefined) evidence.push(Number.isNaN(noise) ? 'NoiseReductionApplied: declared unknown' : `NoiseReductionApplied: ${noise} (0 means none, 1 means full, by the file's own statement)`);
  const opcodes = [51008, 51009, 51022].map((t) => main!.entries.get(t)?.count ?? 0);
  const exposure = (await shared(50730))?.[0];
  const pipeline = [
    `samples: ${bits}-bit, uncompressed${table ? ', through the file\'s LinearizationTable' : ''}; (sample - black) / (white - black)`,
    `white balance: each colour divided by ${whiteSource} ${fmt(neutral)}, then clipped at 1`,
    `colour: ${via} (calibration illuminant code ${pick === 1 ? ill1 : ill2}; no interpolation between illuminants), then XYZ D50 to linear sRGB`,
    'encoding: the sRGB transfer curve by an exact integer table; 8 bits per channel; no tone curve, sharpening or noise reduction',
    `not applied: opcode lists (${opcodes.join(', ')} bytes: lens shading, bad pixel and distortion corrections), BaselineExposure${exposure === undefined ? '' : ` (${exposure})`}, camera profiles`,
  ];

  return {
    kind: 'mosaic',
    raw: { width, height, bits, layout, little: tiff.little, color: pattern.map((c) => planes.indexOf(c)), blackDim, black, blackH, blackV, white, table, active, crop, orientation, neutral, toSrgb },
    evidence,
    pipeline,
  };
}
