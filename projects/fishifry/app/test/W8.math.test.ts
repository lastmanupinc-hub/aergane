// W8 without its models: the arithmetic (math.ts, face.ts) and the way's rules, with stand-in models whose
// outputs are written here. The real models are measured in W8.model.test.ts.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';

import { reversalFault } from '../src/core/reversal.ts';
import type { Finding, MediaInput, Raster } from '../src/core/types.ts';
import { ask, cropFor, decode, distinct, INPUT } from '../src/ways/W8/face.ts';
import { makeWay, METHOD, MIN_MOVE, SIGN_FROM, unAiFinding, WARPED_FROM } from '../src/ways/W8/index.ts';
import { detectorInput, exp, flowStats, meanSquaredError, netSize, resize, reverseInBox, sigmoid, tensor } from '../src/ways/W8/math.ts';
import { engineFault, MODELS, sha256, Unavailable } from '../src/ways/W8/models.ts';
import type { ModelName, Models } from '../src/ways/W8/models.ts';

const hash = (bytes: Uint8Array | Uint8ClampedArray): string => createHash('sha256').update(bytes).digest('hex');

/** A fixed picture with detail at several scales, from integer arithmetic alone. */
function pattern(width: number, height: number): Raster {
  const data = new Uint8ClampedArray(width * height * 4);
  const wave = (v: number, period: number) => Math.abs(((v % period) + period) % period - period / 2) / (period / 2);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      data[o] = 255 * (0.5 * wave(x + y, 64) + 0.5 * wave(x, 23));
      data[o + 1] = 255 * (0.5 * wave(x - 2 * y, 90) + 0.5 * wave(y, 17));
      data[o + 2] = 255 * (0.6 * wave(3 * x + y, 150) + 0.4 * wave(x * y, 4096));
      data[o + 3] = 255;
    }
  }
  return { width, height, data };
}

/** A smooth bump of movement: `ax`, `ay` pixels at the centre, nothing from `radius` outward. Two planes, u then v. */
function bump(width: number, height: number, cx: number, cy: number, radius: number, ax: number, ay: number): Float32Array {
  const flow = new Float32Array(width * height * 2);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const d2 = ((x - cx) * (x - cx) + (y - cy) * (y - cy)) / (radius * radius);
      const k = d2 < 1 ? (1 - d2) * (1 - d2) : 0;
      flow[y * width + x] = ax * k;
      flow[width * height + y * width + x] = ay * k;
    }
  }
  return flow;
}

test('W8 exp: fixed arithmetic agrees with the engine to 1 part in 10^14', () => {
  for (let x = -40; x <= 40; x += 0.37) {
    const want = Math.exp(x);
    assert.ok(Math.abs(exp(x) - want) <= want * 1e-14, `exp(${x})`);
  }
  assert.equal(exp(0), 1);
  assert.equal(exp(-1000), 0);
  assert.equal(exp(1000), Infinity);
  assert.equal(sigmoid(0), 0.5);
  assert.ok(sigmoid(8) > 0.999 && sigmoid(-8) < 0.001);
});

test('W8 resize: a flat picture stays flat, the same size is a copy, shrinking averages', () => {
  const flat: Raster = { width: 50, height: 30, data: new Uint8ClampedArray(50 * 30 * 4).fill(137) };
  for (const [w, h] of [[20, 12], [100, 77], [50, 30]] as const) {
    const out = resize(flat, w, h);
    assert.equal(out.data.length, w * h * 4);
    assert.ok(out.data.every((v) => v === 137));
  }
  const stripes: Raster = { width: 64, height: 4, data: new Uint8ClampedArray(64 * 4 * 4) };
  for (let i = 0; i < 64 * 4; i++) stripes.data.fill(i % 2 === 0 ? 0 : 255, i * 4, i * 4 + 4);
  const small = resize(stripes, 8, 4);
  assert.ok(small.data.every((v) => v >= 120 && v <= 135), 'one-pixel stripes shrink to their mean, not to one of the two');
  assert.deepEqual(netSize(900, 1035), { width: 400, height: 456 });
  assert.deepEqual(netSize(1000, 500), { width: 800, height: 400 });
  const t = tensor({ width: 1, height: 1, data: new Uint8ClampedArray([255, 0, 124, 255]) });
  assert.ok(Math.abs(t[0]! - (1 - 0.485) / 0.229) < 1e-6 && Math.abs(t[1]! + 0.456 / 0.224) < 1e-6);
});

test('W8 reversal arithmetic: no movement changes no byte; a known warp is undone and measured', () => {
  const picture = pattern(320, 320);
  const box = { left: 0, top: 0, right: 320, bottom: 320 };
  const still: Raster = { width: 320, height: 320, data: new Uint8ClampedArray(picture.data) };
  reverseInBox(picture, still, box, new Float32Array(40 * 40 * 2), 40, 40);
  assert.equal(hash(still.data), hash(picture.data));

  // The known edit: every pixel of the edited picture is read from the fixed picture, moved by a bump of up to
  // (7, -5) pixels. Its reversal to first order is the opposite bump; the field is handed over at half size, as a
  // model would hand it, so the carrying to the picture's size is measured too.
  const edited: Raster = { width: 320, height: 320, data: new Uint8ClampedArray(picture.data) };
  reverseInBox(picture, edited, box, bump(320, 320, 160, 160, 110, 7, -5), 320, 320);
  const back = bump(160, 160, 79.75, 79.75, 55, -3.5, 2.5);
  const reversed: Raster = { width: 320, height: 320, data: new Uint8ClampedArray(edited.data) };
  reverseInBox(edited, reversed, box, back, 160, 160);
  const before = meanSquaredError(edited, picture, box), after = meanSquaredError(reversed, picture, box);
  assert.ok(before > 200, `the edit is visible: mean squared error ${before}`);
  assert.ok(after < before / 4, `the reversal is at least four times nearer the fixed picture: ${after} against ${before}`);
  const again: Raster = { width: 320, height: 320, data: new Uint8ClampedArray(edited.data) };
  reverseInBox(edited, again, box, back, 160, 160);
  assert.equal(hash(again.data), hash(reversed.data));

  const stats = flowStats(back, 160, 160);
  assert.ok(stats.finite && Math.abs(stats.max - Math.sqrt(3.5 * 3.5 + 2.5 * 2.5)) < 0.01 && stats.peakX === 80 && stats.peakY === 80);
  assert.equal(flowStats(new Float32Array([NaN, 0]), 1, 1).finite, false);
});

/** The detector's outputs for one face: a single cell of the step-16 grid above the score, every other cell silent. */
function oneFace(cx: number, cy: number, w: number, h: number, score = 0.97): Record<string, Float32Array> {
  const out: Record<string, Float32Array> = {};
  for (const stride of [8, 16, 32]) {
    const cells = (INPUT / stride) * (INPUT / stride);
    out[`cls_${stride}`] = new Float32Array(cells);
    out[`obj_${stride}`] = new Float32Array(cells);
    out[`bbox_${stride}`] = new Float32Array(cells * 4);
  }
  const col = Math.floor(cx / 16), row = Math.floor(cy / 16), i = row * 40 + col;
  out.cls_16![i] = score;
  out.obj_16![i] = score;
  out.bbox_16!.set([cx / 16 - col, cy / 16 - row, Math.log(w / 16), Math.log(h / 16)], i * 4);
  return out;
}

test('W8 faces: the detector\'s grid is read into picture pixels; overlapping boxes are one face; the crop is the authors\'', () => {
  const picture = pattern(1280, 960);
  const asked = ask(picture, 640);
  assert.equal(asked.data.length, 3 * 640 * 640);
  assert.equal(asked.scaleX, 2);
  assert.equal(asked.scaleY, 2);
  assert.equal(asked.data[640 * 479 + 639]! > 0 || asked.data[640 * 479 + 638]! > 0, true, 'the picture fills 640 x 480');
  assert.equal(asked.data[640 * 480], 0, 'below it the input is zero');
  const faces = decode(oneFace(300, 200, 100, 130), asked);
  assert.equal(faces.length, 1);
  const f = faces[0]!;
  assert.ok(Math.abs(f.x - 500) < 0.01 && Math.abs(f.y - 270) < 0.01 && Math.abs(f.width - 200) < 0.01 && Math.abs(f.height - 260) < 0.01);
  assert.equal(distinct([f, { ...f, x: f.x + 5, score: 0.95 }, { ...f, x: f.x + 600, score: 0.93 }]).length, 2);
  // square side 230 on the centre (600, 400): 485..715 by 285..515; widened by 92 left, right and below, 153 above.
  const exact = { x: 500, y: 270, width: 200, height: 260, score: 0.97 };
  assert.deepEqual(cropFor(exact, 1280, 960), { left: 393, top: 132, right: 807, bottom: 607 });
  assert.deepEqual(cropFor({ ...exact, x: 0, y: 0 }, 1280, 960), { left: 0, top: 0, right: 307, bottom: 337 });
  assert.throws(() => decode({}, asked), /not the shape/);
});

/** Stand-in models: one face (seen when the picture is fitted into 640, not again at 320), a classifier value, and a flow field made for the size asked. */
function standIn(logit: number, flow: (width: number, height: number) => Float32Array, face = true, detector: readonly number[] = [-1, 1]): Models & { runs: ModelName[] } {
  const runs: ModelName[] = [];
  return {
    runs,
    async run(model, _data, dims) {
      // The detector of generated pictures answers (generated, photograph); `runs` lists the reversal's models only.
      if (model === 'detector') return { logits: new Float32Array(detector) };
      runs.push(model);
      if (model === 'yunet') return face && runs.filter((m) => m === 'yunet').length === 1 ? oneFace(300, 200, 100, 130) : oneFace(300, 200, 100, 130, 0.2);
      if (model === 'global') return { logit: new Float32Array([logit]) };
      return { flow: flow(dims[3]!, dims[2]!) };
    },
    async release() {},
  };
}

function inputOf(picture: Raster, kind: 'picture' | 'video' = 'picture'): MediaInput {
  return {
    name: 'received.jpg',
    size: 1,
    read: async () => new Uint8Array(0),
    container: kind === 'picture' ? { format: 'jpeg', kind, mime: 'image/jpeg', detail: 'test' } : { format: 'mp4', kind, mime: 'video/mp4', detail: 'test' },
    pixels: async () => picture,
  };
}

const unfilter = (findings: Finding[]): Finding => findings.find((f) => f.operation === 'unfilter')!;

test('W8 way: a warped face is reversed, named, said to be an estimate, and the same input gives the same bytes', async () => {
  const picture = pattern(1280, 960);
  const before = hash(picture.data);
  const field = (w: number, h: number) => bump(w, h, w / 2, h / 2, w / 3, 6, 2);
  const first = await makeWay(async () => standIn(3, field)).probe(inputOf(picture));
  assert.equal(hash(picture.data), before, 'the shared raster is not written into');
  assert.equal(first.length, 2);
  const found = unfilter(first);
  assert.equal(found.state, 'DETERMINISTIC_COMPLIANCE');
  assert.equal(found.basis, 'reversal');
  assert.deepEqual(found.method, METHOD);
  assert.equal(found.method!.weights, MODELS.local.sha256);
  assert.equal(found.edits!.length, 1);
  assert.match(found.edits![0]!.kind, /face reshaping/);
  assert.match(found.edits![0]!.where, /face 1 of 1: the rectangle \(39\d, 13\d\) to \(80\d, 60\d\) of a 1280 by 960 picture, most around \(\d+, \d+\)/);
  assert.match(found.edits![0]!.measure, /classifier gives 0\.953 .* up to 6\.\d pixels of this picture/);
  assert.equal(reversalFault(found.output!, found.method!, found.edits!), undefined, 'the file states what the finding states');
  assert.match(found.output!.note, /estimate/);
  assert.match(found.condition, /estimate, not the original/);
  const second = unfilter(await makeWay(async () => standIn(3, field)).probe(inputOf(picture)));
  assert.equal(hash(second.output!.bytes), hash(found.output!.bytes));
  const unAi = first.find((f) => f.operation === 'un-ai')!;
  assert.equal(unAi.state, 'NO_DETERMINISTIC_OUTCOME');
  assert.equal(unAi.output, undefined);
});

test('W8 way: no edit found means nothing is returned', async () => {
  const picture = pattern(1280, 960);
  const field = (w: number, h: number) => bump(w, h, w / 2, h / 2, w / 3, 6, 2);
  const below = sigmoid(-0.1) < WARPED_FROM;
  assert.ok(below);
  // the classifier says no: the flow predictor is not even asked
  const calm = standIn(-0.1, field);
  const none = unfilter(await makeWay(async () => calm).probe(inputOf(picture)));
  assert.equal(none.state, 'NO_DETERMINISTIC_OUTCOME');
  assert.equal(none.output, undefined);
  assert.equal(none.edits, undefined);
  assert.equal(none.basis, undefined);
  assert.match(none.condition, /not proof that nothing was done/);
  assert.deepEqual(calm.runs, ['yunet', 'yunet', 'global']);
  // the classifier says yes, the field moves nothing by a pixel: signs are named, nothing is returned
  const faint = unfilter(await makeWay(async () => standIn(3, (w, h) => bump(w, h, w / 2, h / 2, w / 3, MIN_MOVE / 2, 0))).probe(inputOf(picture)));
  assert.equal(faint.state, 'NO_DETERMINISTIC_OUTCOME');
  assert.equal(faint.output, undefined);
  assert.equal(faint.edits!.length, 1);
  assert.match(faint.edits![0]!.kind, /signs only/);
  // no face
  const empty = unfilter(await makeWay(async () => standIn(3, field, false)).probe(inputOf(picture)));
  assert.equal(empty.state, 'NO_DETERMINISTIC_OUTCOME');
  assert.equal(empty.output, undefined);
  assert.match(empty.condition, /No face was found/);
});

test('W8 way: a video, an undecodable picture, a missing model and a failing model are named, never thrown', async () => {
  const picture = pattern(64, 64);
  const never = async (): Promise<Models> => { throw new Error('not reached'); };
  const video = unfilter(await makeWay(never).probe(inputOf(picture, 'video')));
  assert.equal(video.state, 'NO_DETERMINISTIC_OUTCOME');
  assert.match(video.requirement!, /frame source/);
  const blind = unfilter(await makeWay(never).probe({ ...inputOf(picture), pixels: undefined }));
  assert.match(blind.condition, /did not decode/);
  const refused = Object.assign(new Error('more pixels than this build decodes'), { code: 'TOO_LARGE' });
  const large = unfilter(await makeWay(never).probe({ ...inputOf(picture), pixels: async () => { throw refused; } }));
  assert.match(large.condition, /TOO_LARGE/);
  const absent = unfilter(await makeWay(async () => { throw new Unavailable('this build does not carry fal-local.onnx', 'run fetch-w8'); }).probe(inputOf(picture)));
  assert.match(absent.condition, /does not carry fal-local\.onnx/);
  assert.equal(absent.requirement, 'run fetch-w8');
  let released = 0;
  const failing: Models = { run: async () => { throw new RangeError('Array buffer allocation failed'); }, release: async () => { released++; } };
  const failed = unfilter(await makeWay(async () => failing).probe(inputOf(picture)));
  assert.equal(failed.state, 'NO_DETERMINISTIC_OUTCOME');
  assert.match(failed.condition, /allocation failed/);
  assert.equal(released, 1);
  const nan = unfilter(await makeWay(async () => standIn(3, (w, h) => new Float32Array(w * h * 2).fill(NaN))).probe(inputOf(pattern(1280, 960))));
  assert.equal(nan.state, 'NO_DETERMINISTIC_OUTCOME');
  assert.equal(nan.output, undefined);
});

test('W8 engine: an engine without WebAssembly SIMD is refused by name; SHA-256 is the standard one', async () => {
  assert.equal(engineFault(), undefined, 'this engine has fixed-width SIMD');
  assert.match(engineFault({})!.message, /no WebAssembly/);
  assert.match(engineFault({ WebAssembly: { validate: () => false } })!.requirement, /iOS 16\.4/);
  assert.equal(await sha256(new TextEncoder().encode('abc')), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test('W8 detector input: the centre square at 256, value / 255, and no resize when the shorter side is 256 already', () => {
  const wide = pattern(259, 256);
  const input = detectorInput(wide);
  assert.equal(input.length, 3 * 256 * 256);
  // 259 - 256 = 3 columns over; half of it, 1.5, goes to the even neighbour: 2 columns are left out on the left
  for (const [x, y] of [[0, 0], [255, 255], [17, 200]] as const) {
    for (let c = 0; c < 3; c++) assert.equal(input[c * 65536 + y * 256 + x], Math.fround(wide.data[(y * 259 + x + 2) * 4 + c]! / 255));
  }
  // 1 row over: half of it, 0.5, goes to 0
  const tall = pattern(256, 257);
  assert.equal(detectorInput(tall)[256], Math.fround(tall.data[256 * 4]! / 255));
  const big = detectorInput(pattern(1200, 800));
  assert.equal(big.length, 3 * 65536);
  for (const v of big) assert.ok(v >= 0 && v <= 1);
  assert.equal(hash(new Uint8Array(big.buffer)), hash(new Uint8Array(detectorInput(pattern(1200, 800)).buffer)));
});

test('W8 un-AI: a detector value is a sign named in edits under NO_DETERMINISTIC_OUTCOME; never an output, a basis or another state', async () => {
  const raster = pattern(640, 480);
  const asked: MediaInput = {
    name: 'received.jpg', size: 1, read: async () => new Uint8Array(0),
    container: { format: 'jpeg', kind: 'picture', mime: 'image/jpeg', detail: 'test' }, pixels: async () => raster,
  };
  const still = (w: number, h: number) => new Float32Array(2 * w * h);
  const unAi = async (detector: readonly number[]): Promise<Finding> =>
    (await makeWay(async () => standIn(-5, still, true, detector)).probe(asked)).find((f) => f.operation === 'un-ai')!;

  const sign = await unAi([2, -1]); // softmax first entry 0.953
  assert.equal(sign.state, 'NO_DETERMINISTIC_OUTCOME');
  assert.equal(sign.output, undefined);
  assert.equal(sign.basis, undefined);
  assert.equal(sign.method, undefined);
  assert.equal(sign.edits?.length, 1);
  assert.match(sign.edits![0]!.kind, /signs of full generation \(a score, not proof\)/);
  assert.match(sign.edits![0]!.measure, /0\.953/);
  assert.match(sign.edits![0]!.where, /640 by 480/);
  assert.match(sign.condition, /a sign, not proof/);
  assert.ok(sign.evidence.some((line) => line.includes(MODELS.detector.sha256)));
  assert.deepEqual(await unAi([2, -1]), sign);

  const none = await unAi([-1, 1]); // 0.119
  assert.equal(none.state, 'NO_DETERMINISTIC_OUTCOME');
  assert.equal(none.edits, undefined);
  assert.equal(none.output, undefined);
  assert.match(none.condition, /not proof that it is a photograph/);

  // a detector that fails takes nothing from the other finding, and is named
  const broken = await makeWay(async () => standIn(-5, still, true, [NaN, 0])).probe(asked);
  assert.equal(broken.length, 2);
  assert.match(broken.find((f) => f.operation === 'un-ai')!.condition, /could not be run \(the detector's output is not two numbers\)/);
  assert.match(broken.find((f) => f.operation === 'unfilter')!.condition, /found none it can reverse/);

  // the value counted from, and a file nothing looked at
  assert.equal(unAiFinding({ value: SIGN_FROM, width: 10, height: 10 }).edits?.length, 1);
  assert.equal(unAiFinding({ value: SIGN_FROM - 0.0001, width: 10, height: 10 }).edits, undefined);
  const notAsked = unAiFinding();
  assert.equal(notAsked.state, 'NO_DETERMINISTIC_OUTCOME');
  assert.equal(notAsked.edits, undefined);
  assert.match(notAsked.condition, /says nothing about whether AI was used/);
});
