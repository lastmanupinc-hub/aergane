// Way W4 on fixed vectors. Every DNG here is built from bytes in this file; nothing is random, nothing is read from disk.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { crc32 as zcrc32, inflateSync } from 'node:zlib';
import { gate } from '../src/core/gate.ts';
import { fromBytes } from '../src/core/input.ts';
import type { Finding, MediaInput, PlatformBridge } from '../src/core/types.ts';
import { D50, D65, SRGB_TO_XYZ_D50, XYZ_D50_TO_SRGB, adapt, apply, encodeTableSrgb, mul } from '../src/ways/W4/color.ts';
import { develop, readPlane } from '../src/ways/W4/develop.ts';
import { readDng } from '../src/ways/W4/dng.ts';
import { captureStill, videoFindings, way } from '../src/ways/W4/index.ts';
import { crc32, encodePng } from '../src/ways/W4/png.ts';

// ---- a DNG writer for the vectors -------------------------------------------------------------------------------

type Field = [tag: number, type: number, values: number[]];
const BYTE = 1, ASCII = 2, SHORT = 3, LONG = 4, RATIONAL = 5, SRATIONAL = 10;

class Writer {
  parts: number[] = [];
  little: boolean;
  constructor(little: boolean) {
    this.little = little;
    this.parts.push(...(little ? [0x49, 0x49, 42, 0] : [0x4d, 0x4d, 0, 42]), 0, 0, 0, 0);
  }
  int(value: number, size: number): number[] {
    const out: number[] = [];
    for (let i = 0; i < size; i++) out.push((value >>> (8 * (this.little ? i : size - 1 - i))) & 0xff);
    return out;
  }
  put(data: ArrayLike<number>): number {
    if (this.parts.length % 2) this.parts.push(0);
    const at = this.parts.length;
    for (let i = 0; i < data.length; i++) this.parts.push(data[i]!);
    return at;
  }
  encode(type: number, values: number[]): number[] {
    const size = type === SHORT ? 2 : type === LONG || type === RATIONAL || type === SRATIONAL ? 4 : 1;
    return values.flatMap((v) => this.int(v, size));
  }
  /** Writes a directory and returns its offset. Rationals are given as numerator, denominator pairs. */
  dir(fields: Field[]): number {
    const sorted = [...fields].sort((a, b) => a[0] - b[0]);
    const entries: number[] = [];
    for (const [tag, type, values] of sorted) {
      const data = this.encode(type, values);
      const count = type === RATIONAL || type === SRATIONAL ? values.length / 2 : values.length;
      const value = data.length <= 4 ? [...data, 0, 0, 0, 0].slice(0, 4) : this.int(this.put(data), 4);
      entries.push(...this.int(tag, 2), ...this.int(type, 2), ...this.int(count, 4), ...value);
    }
    return this.put([...this.int(sorted.length, 2), ...entries, 0, 0, 0, 0]);
  }
  finish(firstDirectory: number): Uint8Array {
    const out = Uint8Array.from(this.parts);
    out.set(this.int(firstDirectory, 4), 4);
    return out;
  }
}

const ratio = (values: number[], den = 100_000_000): number[] => values.flatMap((v) => [Math.round(v * den), den]);

interface Spec {
  little?: boolean;
  width: number;
  height: number;
  samples: number[];
  bits?: number;
  pattern?: number[];
  black?: number[];
  white?: number;
  neutral?: number[];
  forward?: number[] | null;
  colorMatrix?: number[];
  whiteXy?: number[];
  active?: number[];
  crop?: number[];
  orientation?: number;
  photometric?: number;
  compression?: number;
  rowsPerStrip?: number;
  tile?: [number, number];
  table?: number[];
  preview?: boolean;
  dngVersion?: boolean;
  lieAboutLength?: boolean;
}

// The vectors' camera sees linear sRGB: its forward matrix is sRGB to XYZ D50, its colour matrix XYZ D65 to sRGB.
const CAMERA_FORWARD = SRGB_TO_XYZ_D50;
const CAMERA_COLOR = mul(XYZ_D50_TO_SRGB, adapt(D65, D50));

function pack(w: Writer, samples: number[], width: number, bits: number): number[] {
  if (bits === 16) return samples.flatMap((s) => w.int(s, 2));
  if (bits === 8) return samples;
  const out: number[] = [];
  for (let y = 0; y < samples.length / width; y++) {
    let acc = 0n;
    let held = 0;
    for (let x = 0; x < width; x++) {
      acc = (acc << BigInt(bits)) | BigInt(samples[y * width + x]!);
      held += bits;
    }
    const pad = (8 - (held % 8)) % 8;
    acc <<= BigInt(pad);
    for (let i = (held + pad) / 8 - 1; i >= 0; i--) out.push(Number((acc >> BigInt(8 * i)) & 0xffn));
  }
  return out;
}

function dng(spec: Spec): Uint8Array {
  const w = new Writer(spec.little ?? true);
  const bits = spec.bits ?? 16;
  const fields: Field[] = [
    [254, LONG, [0]],
    [256, LONG, [spec.width]],
    [257, LONG, [spec.height]],
    [258, SHORT, [bits]],
    [259, SHORT, [spec.compression ?? 1]],
    [262, SHORT, [spec.photometric ?? 32803]],
    [271, ASCII, [...'Vector', '\0'].map((c) => c.charCodeAt(0))],
    [274, SHORT, [spec.orientation ?? 1]],
    [277, SHORT, [1]],
    [33421, SHORT, [2, 2]],
    [33422, BYTE, spec.pattern ?? [0, 1, 1, 2]],
    [50713, SHORT, (spec.black ?? [0]).length === 4 ? [2, 2] : [1, 1]],
    [50714, LONG, spec.black ?? [0]],
    [50717, LONG, [spec.white ?? (1 << bits) - 1]],
    [50721, SRATIONAL, ratio(spec.colorMatrix ?? CAMERA_COLOR)],
    [50778, SHORT, [21]],
  ];
  if (spec.dngVersion ?? true) fields.push([50706, BYTE, [1, 4, 0, 0]]);
  if (spec.whiteXy) fields.push([50729, RATIONAL, ratio(spec.whiteXy)]);
  else fields.push([50728, RATIONAL, ratio(spec.neutral ?? [1, 1, 1])]);
  if (spec.forward !== null) fields.push([50964, SRATIONAL, ratio(spec.forward ?? CAMERA_FORWARD)]);
  if (spec.active) fields.push([50829, LONG, spec.active]);
  if (spec.crop) fields.push([50719, LONG, spec.crop.slice(0, 2)], [50720, LONG, spec.crop.slice(2)]);
  if (spec.table) fields.push([50712, SHORT, spec.table]);

  if (spec.tile) {
    const [tw, tl] = spec.tile;
    const offsets: number[] = [];
    const counts: number[] = [];
    for (let ty = 0; ty < Math.ceil(spec.height / tl); ty++) {
      for (let tx = 0; tx < Math.ceil(spec.width / tw); tx++) {
        const tile: number[] = [];
        for (let y = 0; y < tl; y++) for (let x = 0; x < tw; x++) tile.push(spec.samples[(ty * tl + y) * spec.width + tx * tw + x] ?? 0);
        const data = pack(w, tile, tw, bits);
        offsets.push(w.put(data));
        counts.push(data.length);
      }
    }
    fields.push([322, LONG, [tw]], [323, LONG, [tl]], [324, LONG, offsets], [325, LONG, counts]);
  } else {
    const rows = spec.rowsPerStrip ?? spec.height;
    const offsets: number[] = [];
    const counts: number[] = [];
    for (let y = 0; y < spec.height; y += rows) {
      const data = pack(w, spec.samples.slice(y * spec.width, (y + rows) * spec.width), spec.width, bits);
      offsets.push(w.put(data));
      counts.push(data.length + (spec.lieAboutLength ? 4096 : 0));
    }
    if (spec.lieAboutLength) offsets[0] = offsets[0]! + 1_000_000;
    fields.push([278, LONG, [rows]], [273, LONG, offsets], [279, LONG, counts]);
  }
  if (spec.preview) {
    const strip = w.put([10, 20, 30]);
    const sub = w.dir([[254, LONG, [1]], [256, LONG, [1]], [257, LONG, [1]], [258, SHORT, [8, 8, 8]], [259, SHORT, [1]], [262, SHORT, [2]], [273, LONG, [strip]], [277, SHORT, [3]], [278, LONG, [1]], [279, LONG, [3]]]);
    fields.push([330, LONG, [sub]]);
  }
  return w.finish(w.dir(fields));
}

// ---- helpers ----------------------------------------------------------------------------------------------------

const lut = encodeTableSrgb();

function unpng(png: Uint8Array): { width: number; height: number; rgb: Uint8Array } {
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let p = 8;
  let width = 0;
  let height = 0;
  const idat: Uint8Array[] = [];
  const types: string[] = [];
  while (p < png.length) {
    const length = view.getUint32(p);
    const type = String.fromCharCode(...png.subarray(p + 4, p + 8));
    assert.equal(view.getUint32(p + 8 + length), zcrc32(png.subarray(p + 4, p + 8 + length)), `crc of ${type}`);
    if (type === 'IHDR') {
      width = view.getUint32(p + 8);
      height = view.getUint32(p + 12);
      assert.deepEqual([...png.subarray(p + 16, p + 21)], [8, 2, 0, 0, 0]);
    }
    if (type === 'IDAT') idat.push(png.subarray(p + 8, p + 8 + length));
    types.push(type);
    p += 12 + length;
  }
  assert.deepEqual(types, ['IHDR', 'IDAT', 'IEND']);
  const raw = inflateSync(Buffer.concat(idat));
  assert.equal(raw.length, height * (1 + width * 3));
  const rgb = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    assert.equal(raw[y * (1 + width * 3)], 0);
    rgb.set(raw.subarray(y * (1 + width * 3) + 1, (y + 1) * (1 + width * 3)), y * width * 3);
  }
  return { width, height, rgb };
}

async function developed(bytes: Uint8Array, method: 'bilinear' | 'cell' = 'bilinear') {
  const input = fromBytes('vector.dng', bytes);
  const reading = await readDng(input);
  assert.equal(reading.kind, 'mosaic');
  if (reading.kind !== 'mosaic') throw new Error('unreachable');
  return develop(await readPlane(input, reading.raw), reading.raw, method);
}

const channel = (d: { width: number; rgb: Uint8Array }, c: number): number[] => [...d.rgb].filter((_, i) => i % 3 === c);
const of = (findings: Finding[], operation: string): Finding => findings.find((f) => f.way === 'W4' && f.operation === operation)!;

// A 4 by 4 RGGB mosaic of one flat colour: red sites r, green sites g, blue sites b.
const flat = (width: number, height: number, [r, g, b]: [number, number, number], pattern = [0, 1, 1, 2]): number[] =>
  Array.from({ length: width * height }, (_, i) => [r, g, b][pattern[(Math.floor(i / width) & 1) * 2 + ((i % width) & 1)]!]!);

// ---- colour and encoding ---------------------------------------------------------------------------------------

test('W4 colour: D50 white maps to sRGB white, and the matrix is the known XYZ D50 to sRGB one', () => {
  for (const v of apply(XYZ_D50_TO_SRGB, D50)) assert.ok(Math.abs(v - 1) < 1e-12);
  const known = [3.1339, -1.6169, -0.4906, -0.9788, 1.9161, 0.0335, 0.0719, -0.229, 1.4052];
  XYZ_D50_TO_SRGB.forEach((v, i) => assert.ok(Math.abs(v - known[i]!) < 2e-3, `element ${i}: ${v}`));
});

test('W4 encoding: the exact integer table is the sRGB curve, rising from 0 to 255', () => {
  assert.equal(lut[0], 0);
  assert.equal(lut[65535], 255);
  let differing = 0;
  for (let L = 0; L < 65536; L++) {
    const l = L / 65535;
    const e = l <= 0.0031308 ? 12.92 * l : 1.055 * Math.pow(l, 1 / 2.4) - 0.055;
    if (L > 0) assert.ok(lut[L]! >= lut[L - 1]! && lut[L]! - lut[L - 1]! <= 13);
    if (Math.round(255 * e) !== lut[L]) differing++;
  }
  assert.equal(differing, 0);
});

// ---- PNG -------------------------------------------------------------------------------------------------------

test('W4 PNG: a small picture and one longer than a stored block both unpack to the same pixels', () => {
  const small = Uint8Array.from({ length: 3 * 2 * 3 }, (_, i) => (i * 37) & 0xff);
  assert.deepEqual([...unpng(encodePng(3, 2, small)).rgb], [...small]);
  const large = Uint8Array.from({ length: 300 * 100 * 3 }, (_, i) => (i * 7 + (i >> 8)) & 0xff);
  const png = encodePng(300, 100, large);
  assert.equal(png.length, 8 + 25 + 12 + (2 + 90100 + 5 * 2 + 4) + 12);
  assert.deepEqual(unpng(png), { width: 300, height: 100, rgb: large });
  assert.equal(crc32(small), zcrc32(small));
  assert.throws(() => encodePng(2, 2, small), /does not match/);
});

// ---- reading ---------------------------------------------------------------------------------------------------

test('W4 reading: the same samples come back from every layout the reader knows', async () => {
  const width = 6;
  const height = 4;
  const samples = Array.from({ length: width * height }, (_, i) => (i * 157 + 11) % 4096);
  const layouts: Spec[] = [
    { width, height, samples },
    { width, height, samples, little: false },
    { width, height, samples, rowsPerStrip: 1 },
    { width, height, samples, bits: 12 },
    { width, height, samples, bits: 12, little: false, rowsPerStrip: 3 },
    { width, height, samples, tile: [4, 2] },
    { width, height, samples, tile: [4, 2], bits: 12 },
    { width, height, samples: samples.map((s) => s & 0xff), bits: 8 },
  ];
  for (const spec of layouts) {
    const input = fromBytes('layout.dng', dng(spec));
    const reading = await readDng(input);
    assert.equal(reading.kind, 'mosaic');
    if (reading.kind !== 'mosaic') continue;
    assert.deepEqual([...(await readPlane(input, reading.raw))], spec.samples);
  }
});

// ---- development -----------------------------------------------------------------------------------------------

test('W4 development: a flat colour comes out as that colour, by the forward matrix and by the colour matrix', async () => {
  const colour: [number, number, number] = [51200, 25600, 6400];
  const expected = colour.map((v) => lut[v]!);
  for (const spec of [{}, { forward: null }, { forward: null, whiteXy: [0.3127, 0.329] }, { pattern: [2, 1, 1, 0] }, { pattern: [1, 0, 2, 1] }] as Partial<Spec>[]) {
    const d = await developed(dng({ width: 4, height: 4, samples: flat(4, 4, colour, spec.pattern), ...spec }));
    assert.deepEqual([d.width, d.height, d.method], [4, 4, 'bilinear']);
    for (let c = 0; c < 3; c++) assert.deepEqual(channel(d, c), new Array(16).fill(expected[c]), `channel ${c} of ${JSON.stringify(spec)}`);
  }
});

test('W4 development: black level per site, white level and white balance are taken from the file', async () => {
  // Neutral 0.5, 1, 0.25: a grey scene reads half as much red and a quarter as much blue. Black differs per site.
  const black = [100, 200, 300, 100];
  const white = 16484;
  const neutral = [0.5, 1, 0.25];
  const grey = 0.25;
  const pattern = [0, 1, 1, 2];
  const samples = Array.from({ length: 16 }, (_, i) => {
    const site = (Math.floor(i / 4) & 1) * 2 + (i & 1);
    return black[site]! + grey * neutral[pattern[site]!]! * (white - black[site]!);
  });
  assert.ok(samples.every(Number.isInteger));
  const d = await developed(dng({ width: 4, height: 4, samples, black, white, neutral }));
  assert.deepEqual([...d.rgb], new Array(48).fill(lut[Math.round(grey * 65535)]));
  // A sensor at its white level comes out white whatever the neutral is.
  const clipped = await developed(dng({ width: 4, height: 4, samples: new Array(16).fill(white), black, white, neutral }));
  assert.deepEqual([...clipped.rgb], new Array(48).fill(255));
});

test('W4 development: missing colours are the average of the neighbouring samples of that colour', async () => {
  const samples = new Array(16).fill(0);
  samples[2 * 4 + 2] = 40000; // one red site lit, at row 2, column 2
  const d = await developed(dng({ width: 4, height: 4, samples }));
  const red = [
    0, 0, 0, 0,
    0, 10000, 20000, 20000,
    0, 20000, 40000, 40000,
    0, 20000, 40000, 40000,
  ].map((v) => lut[v]!);
  assert.deepEqual(channel(d, 0), red);
  assert.deepEqual(channel(d, 1), new Array(16).fill(0));
  assert.deepEqual(channel(d, 2), new Array(16).fill(0));
});

test('W4 development: one pixel per 2 by 2 cell, nothing interpolated', async () => {
  const samples = [
    40000, 20000, 8000, 4000,
    10000, 6000, 2000, 1000,
    400, 200, 60000, 30000,
    100, 60, 50000, 12000,
  ];
  const d = await developed(dng({ width: 4, height: 4, samples }), 'cell');
  assert.deepEqual([d.width, d.height, d.method], [2, 2, 'cell']);
  const cells = [[40000, 15000, 6000], [8000, 3000, 1000], [400, 150, 60], [60000, 40000, 12000]];
  assert.deepEqual([...d.rgb], cells.flat().map((v) => lut[v]!));
});

test('W4 development: active area, default crop, linearization table and orientation are applied as the file states', async () => {
  // 8 by 6 stored; the active area is rows 2-5, columns 2-7; the crop keeps 4 by 2 from (1, 1) of the active area.
  const width = 8;
  const height = 6;
  const samples = new Array(width * height).fill(7); // 7 is "black" through the table below
  const mark = (row: number, column: number, value: number) => (samples[(2 + row) * width + 2 + column] = value);
  mark(2, 2, 3); // a red site of the active area (row 2, column 2), stored as table index 3
  const table = [0, 100, 200, 60000, 0, 0, 0, 0];
  const base: Spec = { width, height, samples, table, white: 60000, active: [2, 2, 6, 8], crop: [1, 1, 4, 2] };
  const d = await developed(dng(base));
  assert.deepEqual([d.width, d.height], [4, 2]);
  // Crop pixel (i, j) is active column 1 + i, row 1 + j. The lit site is at the white level (1.0); the green sites beside it
  // read half of it in red, the blue sites diagonal to it a quarter.
  const [q, h, f] = [lut[16384]!, lut[32768]!, 255];
  assert.deepEqual(channel(d, 0), [q, h, q, 0, h, f, h, 0]);

  const turned = await developed(dng({ ...base, orientation: 6 }));
  assert.deepEqual([turned.width, turned.height], [2, 4]);
  // Orientation 6: stored row 0 is the right-hand side, stored column 0 the top.
  assert.deepEqual(channel(turned, 0), [h, q, f, h, h, q, 0, 0]);
  const flipped = await developed(dng({ ...base, orientation: 3 }));
  assert.deepEqual(channel(flipped, 0), [0, h, f, h, 0, q, h, q]);
});

// ---- the way ---------------------------------------------------------------------------------------------------

test('W4 way: a picked mosaic DNG is developed for unfilter and left unsettled for un-AI, the same bytes every time', async () => {
  const bytes = dng({ width: 4, height: 4, samples: flat(4, 4, [51200, 25600, 6400]), preview: true });
  const first = await gate(fromBytes('shot.dng', bytes), [way]);
  const second = await gate(fromBytes('shot.dng', bytes), [way]);
  assert.equal(first.unfilter.state, 'DETERMINISTIC_COMPLIANCE');
  assert.equal(first.unAi.state, 'NO_DETERMINISTIC_OUTCOME');
  const unfilter = of(first.unfilter.deciding, 'unfilter');
  assert.equal(unfilter.output?.mime, 'image/png');
  assert.deepEqual(unfilter.output?.bytes, of(second.unfilter.deciding, 'unfilter').output?.bytes);
  const picture = unpng(unfilter.output!.bytes);
  assert.deepEqual([picture.width, picture.height], [4, 4]);
  assert.deepEqual([...picture.rgb.subarray(0, 3)], [51200, 25600, 6400].map((v) => lut[v]!));
  assert.ok(unfilter.evidence.some((line) => line.includes('rendered previews in the file: 1')));
  assert.ok(unfilter.evidence.some((line) => line.includes('PhotometricInterpretation 32803')));
  assert.ok(unfilter.evidence.some((line) => line.includes('carries no signature')));
  const unAi = of(first.unAi.deciding, 'un-ai');
  assert.equal(unAi.output, undefined);
  assert.match(unAi.requirement ?? '', /fishifry's camera/);
});

test('W4 way: what it cannot prove or read is refused with the reason, and other files are left to other ways', async () => {
  const samples = flat(4, 4, [1000, 2000, 3000]);
  const states = async (bytes: Uint8Array, name = 'x.dng') => {
    const result = await gate(fromBytes(name, bytes), [way]);
    return { result, mine: [...result.unfilter.findings, ...result.unAi.findings].filter((f) => f.way === 'W4') };
  };

  const linear = await states(dng({ width: 4, height: 4, samples, photometric: 34892 }));
  assert.deepEqual(linear.mine.map((f) => f.state), ['NO_DETERMINISTIC_OUTCOME', 'NO_DETERMINISTIC_OUTCOME']);
  assert.match(linear.mine[0]!.condition, /already demosaiced/);

  const compressed = await states(dng({ width: 4, height: 4, samples, compression: 7 }));
  assert.deepEqual(compressed.mine.map((f) => f.state), ['NO_DETERMINISTIC_OUTCOME', 'NO_DETERMINISTIC_OUTCOME']);
  assert.match(compressed.mine[0]!.requirement ?? '', /limit of fishifry/);

  const odd = await states(dng({ width: 6, height: 6, samples: flat(6, 6, [1, 2, 3]), active: [1, 1, 5, 5] }));
  assert.deepEqual(odd.mine.map((f) => f.state), ['NO_DETERMINISTIC_OUTCOME', 'NO_DETERMINISTIC_OUTCOME']);
  assert.match(odd.mine[0]!.condition, /without a guess/);

  const broken = await states(dng({ width: 4, height: 4, samples, lieAboutLength: true }));
  assert.equal(broken.result.unfilter.state, 'INVALID_INPUT');
  assert.equal(broken.result.unAi.state, 'INVALID_INPUT');

  const plainTiff = await states(dng({ width: 4, height: 4, samples, dngVersion: false }), 'x.tif');
  assert.equal(plainTiff.result.container?.format, 'tiff');
  assert.deepEqual(plainTiff.mine, []);
  const jpeg = await states(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 0xff, 0xd9]), 'x.jpg');
  assert.deepEqual(jpeg.mine, []);
  assert.equal(jpeg.result.unfilter.state, 'NO_DETERMINISTIC_OUTCOME');
});

// ---- capture ---------------------------------------------------------------------------------------------------

function bridge(platform: 'android' | 'ios', file: Uint8Array, overrides: Record<string, unknown> = {}): PlatformBridge & { calls: string[] } {
  const calls: string[] = [];
  return {
    platform,
    calls,
    async call<T>(method: string, args?: Record<string, unknown>): Promise<T> {
      calls.push(method);
      if (method in overrides) return overrides[method] as T;
      if (method === 'W4.capabilities') return { raw: true, details: [] } as T;
      if (method === 'W4.captureStill') {
        const record = platform === 'android'
          ? { platform, path: 'camera2/RAW_SENSOR', details: ['REQUEST_AVAILABLE_CAPABILITIES includes RAW'] }
          : { platform, path: 'avfoundation/bayer-raw', details: ['isBayerRAWPixelFormat: true'] };
        return { handle: 'h1', name: 'capture.dng', size: file.length, record } as T;
      }
      if (method === 'W4.read') {
        const { offset, length } = args as { offset: number; length: number };
        return { base64: Buffer.from(file.subarray(offset, offset + length)).toString('base64') } as T;
      }
      return {} as T;
    },
  };
}

test('W4 capture: a picture fishifry takes through the sensor path answers both operations, with the platform\'s words as evidence', async () => {
  const file = dng({ width: 4, height: 4, samples: flat(4, 4, [51200, 25600, 6400]) });
  for (const platform of ['android', 'ios'] as const) {
    const native = bridge(platform, file);
    const shot = await captureStill(native);
    assert.ok('input' in shot);
    if (!('input' in shot)) continue;
    const result = await gate(shot.input as MediaInput, [way]);
    assert.equal(result.unfilter.state, 'DETERMINISTIC_COMPLIANCE');
    assert.equal(result.unAi.state, 'DETERMINISTIC_COMPLIANCE');
    const unAi = of(result.unAi.deciding, 'un-ai');
    assert.deepEqual([...unpng(unAi.output!.bytes).rgb.subarray(0, 3)], [51200, 25600, 6400].map((v) => lut[v]!));
    assert.ok(unAi.evidence[0]!.includes(platform === 'android' ? 'camera2/RAW_SENSOR' : 'avfoundation/bayer-raw'));
    assert.ok(unAi.evidence[1]!.includes(platform === 'android' ? 'minimal pre-processing' : 'bypasses the advanced processing'));
    await shot.release();
    assert.equal(native.calls.at(-1), 'W4.discard');
  }
});

test('W4 capture: a capture in an encoding the pipeline does not read is returned as the sensor data itself', async () => {
  const file = dng({ width: 4, height: 4, samples: flat(4, 4, [1, 2, 3]), compression: 7 });
  const shot = await captureStill(bridge('ios', file));
  assert.ok('input' in shot);
  if (!('input' in shot)) return;
  const result = await gate(shot.input as MediaInput, [way]);
  for (const verdict of [result.unfilter, result.unAi]) {
    assert.equal(verdict.state, 'DETERMINISTIC_COMPLIANCE');
    assert.equal(verdict.deciding[0]!.output?.mime, 'image/x-adobe-dng');
    assert.deepEqual(verdict.deciding[0]!.output?.bytes, file);
    assert.match(verdict.deciding[0]!.condition, /does not develop it/);
  }
});

test('W4 capture: a device without sensor output, or a capture without its record, gives no picture', async () => {
  const file = dng({ width: 4, height: 4, samples: flat(4, 4, [1, 2, 3]) });
  const none = await captureStill(bridge('android', file, { 'W4.capabilities': { raw: false, reason: 'no camera reports the RAW capability', details: ['cameras: 2'] } }));
  assert.ok('refused' in none);
  if ('refused' in none) {
    assert.deepEqual(none.refused.map((f) => [f.operation, f.state]), [['unfilter', 'NO_DETERMINISTIC_OUTCOME'], ['un-ai', 'NO_DETERMINISTIC_OUTCOME']]);
    assert.match(none.refused[0]!.requirement ?? '', /REQUEST_AVAILABLE_CAPABILITIES_RAW/);
  }
  const wrong = bridge('ios', file, { 'W4.captureStill': { handle: 'h', name: 'c.dng', size: file.length, record: { platform: 'ios', path: 'camera2/RAW_SENSOR', details: [] } } });
  await assert.rejects(captureStill(wrong), /without a record/);
});

test('W4 video: nothing to return on either platform, said plainly', () => {
  for (const platform of ['android', 'ios'] as const) {
    const findings = videoFindings(platform);
    assert.deepEqual(findings.map((f) => [f.way, f.operation, f.state]), [['W4', 'unfilter', 'NO_DETERMINISTIC_OUTCOME'], ['W4', 'un-ai', 'NO_DETERMINISTIC_OUTCOME']]);
    assert.ok(findings.every((f) => f.requirement && f.evidence.length > 0));
  }
});
