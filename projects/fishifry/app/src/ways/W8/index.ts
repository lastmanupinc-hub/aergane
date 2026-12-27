// W8, learned reversal (F-0010; tandem/W8/facts): a trained model with fixed weights finds an edit in a received
// picture and reverses it, on the device.
//
// What this build finds and reverses: face reshaping (a warp of a face: slimming, feature resizing), with
// FALdetector (Wang, Wang, Owens, Zhang, Efros, "Detecting Photoshopped Faces by Scripting Photoshop", ICCV 2019;
// Apache-2.0). Its classifier says whether a face was warped; its flow predictor says where each part was moved
// from, and reading the picture back along that field is the reversal. Nothing else is in reach today: for
// smoothing, colour filters, body reshaping, AI retouching and AI fill no model that reverses the edit is published
// with weights under a licence that allows this use (the facts name each, and who could open it).
//
// The four requirements of a reversal:
// 1. The edit is named (which face, where, what the two models measured). No edit found: nothing is returned.
// 2. Repeatable to the byte: fixed weights named by SHA-256 and hashed again before use, a WebAssembly runtime on
//    one thread, W8's own arithmetic around it (math.ts), the core's fixed PNG encoder. No random draw, no clock.
// 3. Said to be an estimate: the output is built by the core's `reversalOutput`, which writes it into the file.
// 4. Licences: Apache-2.0 (FALdetector), MIT (YuNet, onnxruntime-web); their texts ship beside the models.
//
// For "un-AI" nothing is reversed. A small detector (Deckard618/imdet pe_tiny, Apache-2.0) gives a value that the
// whole picture was generated; from SIGN_FROM it is named in `edits` under NO_DETERMINISTIC_OUTCOME: a sign, never
// proof, never a verdict (F-0010; meta-gate M4).

import { reversalOutput } from '../../core/reversal.ts';
import type { EditFound, Finding, MediaInput, Method, Raster, Way } from '../../core/types.ts';
import { ask, bySize, cropFor, decode, distinct, FITS } from './face.ts';
import type { Face } from './face.ts';
import { crop, DETECTOR_SIDE, detectorInput, flowStats, netSize, resize, reverseInBox, sigmoid, tensor } from './math.ts';
import type { Box, FlowStats } from './math.ts';
import { MODELS, openModels, RUNTIME, RUNTIME_LINE, Unavailable, webAssets } from './models.ts';
import type { Models } from './models.ts';

/** At most this many faces are judged, the largest first; each takes the two large models one run. */
export const MAX_FACES = 4;
/** A face whose crop is shorter than this on its shorter side is not judged: the model would see mostly enlargement. */
export const MIN_CROP = 100;
/** A face counts as warped from this value of the classifier (the threshold its authors score accuracy at). */
export const WARPED_FROM = 0.5;
/** A face is reversed only when the flow field moves some part by at least this many pixels at the model's scale. */
export const MIN_MOVE = 1;

export const METHOD: Method = {
  name: `FALdetector flow reversal (Wang, Wang, Owens, Zhang, Efros, ICCV 2019) in ${RUNTIME.name} ${RUNTIME.version}, WebAssembly, one thread`,
  version: 'W8.1',
  weights: MODELS.local.sha256,
};

export interface FaceReport {
  face: Face;
  /** The part of the picture the models were shown. */
  crop: Box;
  /** True when the crop is too small to judge; the models were not asked. */
  small: boolean;
  /** The classifier's value that this face was warped, 0 to 1. */
  probability?: number;
  /** The flow field's size and what it says; present when the classifier reached WARPED_FROM. */
  net?: { width: number; height: number };
  flow?: FlowStats;
  reversed: boolean;
}

export interface Reading {
  /** How many faces the detector found in all. */
  found: number;
  /** The faces judged, largest first. */
  faces: FaceReport[];
  /** The picture with every reversed face; present when at least one was reversed. */
  raster?: Raster;
}

/** The whole method on one decoded picture. The picture is read, never written into. */
export async function read(picture: Raster, models: Models): Promise<Reading> {
  let all: Face[] = [];
  for (const fit of FITS) {
    const asked = ask(picture, fit);
    all = all.concat(decode(await models.run('yunet', asked.data, [1, 3, 640, 640]), asked));
  }
  const found = distinct(all);
  const faces: FaceReport[] = bySize(found).slice(0, MAX_FACES).map((face) => {
    const box = cropFor(face, picture.width, picture.height);
    const shorter = Math.min(box.right - box.left, box.bottom - box.top);
    return { face, crop: box, small: shorter < MIN_CROP, reversed: false };
  });

  const inputs = new Map<FaceReport, { data: Float32Array; width: number; height: number }>();
  for (const report of faces) {
    if (report.small) continue;
    const size = netSize(report.crop.right - report.crop.left, report.crop.bottom - report.crop.top);
    const data = tensor(resize(crop(picture, report.crop), size.width, size.height));
    inputs.set(report, { data, ...size });
    const out = await models.run('global', data, [1, 3, size.height, size.width]);
    const logit = Object.values(out)[0];
    if (!logit || logit.length !== 1 || logit[0] !== logit[0]) throw new Error("the classifier's output is not one number");
    report.probability = sigmoid(logit[0]!);
  }

  let raster: Raster | undefined;
  for (const report of faces) {
    const input = inputs.get(report);
    if (!input || report.probability === undefined || report.probability < WARPED_FROM) continue;
    const out = await models.run('local', input.data, [1, 3, input.height, input.width]);
    const flow = Object.values(out)[0];
    const stats = flow ? flowStats(flow, input.width, input.height) : undefined;
    if (!flow || !stats || !stats.finite) throw new Error("the flow predictor's output is not a field of finite numbers at the size of its input");
    report.net = { width: input.width, height: input.height };
    report.flow = stats;
    if (stats.max < MIN_MOVE) continue;
    raster ??= { width: picture.width, height: picture.height, data: new Uint8ClampedArray(picture.data) };
    reverseInBox(picture, raster, report.crop, flow, input.width, input.height);
    report.reversed = true;
  }
  return { found: found.length, faces, raster };
}

const boxWords = (box: Box): string => `(${box.left}, ${box.top}) to (${box.right}, ${box.bottom})`;

/** The edit one face's measurements name. Only for a face the classifier called warped. */
export function editOf(report: FaceReport, index: number, count: number, picture: { width: number; height: number }): EditFound {
  const flow = report.flow, net = report.net;
  const scale = net ? (report.crop.right - report.crop.left) / net.width : 1;
  const peak = flow && net
    ? `, most around (${report.crop.left + Math.floor((flow.peakX + 0.5) * scale)}, ${report.crop.top + Math.floor(((flow.peakY + 0.5) * (report.crop.bottom - report.crop.top)) / net.height)})`
    : '';
  return {
    kind: report.reversed ? 'face reshaping (a warp of the face)' : 'face reshaping (signs only, not reversed)',
    where: `face ${index + 1} of ${count}: the rectangle ${boxWords(report.crop)} of a ${picture.width} by ${picture.height} picture${peak}`,
    measure:
      `FALdetector's classifier gives ${(report.probability ?? 0).toFixed(3)} that this face was warped (0 to 1; counted from ${WARPED_FROM})` +
      (flow
        ? `; its flow predictor finds parts moved by up to ${(flow.max * scale).toFixed(1)} pixels of this picture ` +
          `(${flow.max.toFixed(2)} at the model's scale, mean ${flow.mean.toFixed(2)}; reversed from ${MIN_MOVE})`
        : ''),
  };
}

const LIMITS_LINE =
  'The model\'s authors: "there are still many hard cases, and this is by no means a solved problem." It was trained on faces ' +
  "warped by Photoshop's Face-Aware Liquify and may miss, or misjudge, a warp made by another tool.";
const OTHER_EDITS =
  'Smoothing and beauty filters, colour filters, body reshaping, AI retouching and AI fill are not looked for by this method: ' +
  'no model that reverses them is published with weights under a licence that allows this use.';
const SENDER = 'The picture as it was before any edit, which only the person who sent it holds';

function modelLines(): string[] {
  return [
    `Faces found by ${MODELS.yunet.title}, file SHA-256 ${MODELS.yunet.sha256}.`,
    `${MODELS.global.title}, file SHA-256 ${MODELS.global.sha256}, from the authors' checkpoint SHA-256 ${MODELS.global.from}.`,
    `${MODELS.local.title}, file SHA-256 ${MODELS.local.sha256}, from the authors' checkpoint SHA-256 ${MODELS.local.from}.`,
    RUNTIME_LINE,
  ];
}

function open(condition: string, requirement: string, evidence: string[] = [], edits?: EditFound[]): Finding {
  const finding: Finding = { way: 'W8', operation: 'unfilter', state: 'NO_DETERMINISTIC_OUTCOME', condition, evidence, requirement };
  if (edits && edits.length > 0) finding.edits = edits;
  return finding;
}

/** The answer for "unfilter", from what was read. */
export function unfilterFinding(reading: Reading, picture: { width: number; height: number }): Finding {
  const count = reading.faces.length;
  const perFace = reading.faces.map((report, i) => {
    const at = `Face ${i + 1} of ${count} at ${boxWords(report.crop)}, detector score ${report.face.score.toFixed(3)}: `;
    if (report.small) return at + `too small to judge (the crop is under ${MIN_CROP} pixels on its shorter side).`;
    const p = `classifier ${(report.probability ?? 0).toFixed(3)}`;
    if (!report.flow) return at + `${p}, under ${WARPED_FROM}: no warp found.`;
    return at + `${p}; largest movement ${report.flow.max.toFixed(2)} pixels at the model's scale` + (report.reversed ? '; reversed.' : `, under ${MIN_MOVE}: not reversed.`);
  });
  const more = reading.found > count ? [`${reading.found} faces were found; the ${count} largest were judged.`] : [];
  const evidence = [...perFace, ...more, ...modelLines(), LIMITS_LINE];
  const warped = reading.faces.map((report, i) => ({ report, i })).filter(({ report }) => report.probability !== undefined && report.probability >= WARPED_FROM);
  const edits = (only: boolean) => warped.filter(({ report }) => report.reversed === only).map(({ report, i }) => editOf(report, i, count, picture));

  if (reading.raster && edits(true).length > 0) {
    const reversed = edits(true);
    const output = reversalOutput(reading.raster, METHOD, reversed);
    return {
      way: 'W8',
      operation: 'unfilter',
      state: 'DETERMINISTIC_COMPLIANCE',
      basis: 'reversal',
      condition:
        `A trained model found ${reversed.length === 1 ? 'a reshaped face' : `${reversed.length} reshaped faces`} and moved each part back along the ` +
        'movement it measured. The result is an estimate, not the original, and it is not proof of who is in the picture. ' +
        'Only the faces named were changed; any other edit is still in it.',
      evidence: [
        ...evidence,
        'Within the outer sixteenth of each rectangle the movement fades to nothing, so no edge shows (fishifry\'s addition to the authors\' method). Outside the rectangles no pixel was changed.',
        OTHER_EDITS,
      ],
      edits: [...reversed, ...edits(false)],
      method: METHOD,
      output,
    };
  }
  if (reading.found === 0) {
    return open(
      'No face was found in this picture, and the one trained model in this build that finds an edit and reverses it reads faces only.',
      `${SENDER}; or a published model, under a licence that allows this use, that finds and reverses edits outside faces (none exists today).`,
      [...modelLines(), OTHER_EDITS],
    );
  }
  if (warped.length > 0) {
    return open(
      'A trained model found signs that a face was reshaped, but measured no movement it can reverse. Signs are not proof, and nothing is returned.',
      `${SENDER}.`,
      [...evidence, OTHER_EDITS],
      edits(false),
    );
  }
  return open(
    `A trained model looked at ${count === 1 ? 'the face' : `${count} faces`} in this picture for reshaping and found none it can reverse. ` +
      'That is not proof that nothing was done: the model knows one kind of edit.',
    `${SENDER}; or a published model, under a licence that allows this use, for the other kinds of edit.`,
    [...evidence, OTHER_EDITS],
  );
}

/** The whole picture counts as carrying signs of generation from this value of the detector (0 to 1). */
export const SIGN_FROM = 0.9;

/** The detector's value, 0 to 1, that the whole picture was made by a generator. A score: a sign, never proof. */
export async function readGeneration(picture: Raster, models: Models): Promise<number> {
  const out = await models.run('detector', detectorInput(picture), [1, 3, DETECTOR_SIDE, DETECTOR_SIDE]);
  const logits = Object.values(out)[0];
  if (!logits || logits.length !== 2 || logits[0] !== logits[0] || logits[1] !== logits[1]) throw new Error("the detector's output is not two numbers");
  return sigmoid(logits[0]! - logits[1]!); // the softmax of (generated, photograph), first entry
}

const NO_AI_REVERSAL = [
  'AI retouching: the published reversal models (FRRffusion, DeltaFRR) have no code or weights released.',
  'AI fill: what was under a fill is not in the file; published models can name the region (TruFor, CAT-Net, IML-ViT) but none returns the earlier picture, and they are too large for a phone or licensed for non-profit use only.',
];
const DETECTOR_LIMITS =
  'The detector\'s authors: "A score is a probability, not proof." "Recent generators are missed about 30-35% of the time by the PE models." ' +
  '"Compression, resizing, screenshots, filters and edits change the scores." ' +
  '"Do not use a score as the only basis for a decision about a person (legal, disciplinary, professional, journalistic or other)."';
const DETECTOR_MEASURED =
  `Measured for this build on 32 fixed pictures: 10 of 12 generated pictures reached ${SIGN_FROM} and none of 20 photographs did; ` +
  '3 of the 20 photographs were above 0.5. A small sample, and the value counted from was set on it.';
const PROOF = "Proof: the file's own record or the generator's mark (ways W5 and W10); or the picture's source, from the person who sent it.";

/** What the detector of generated pictures gave for this file: its value, or why it did not run. Absent: it was not asked. */
export type Looked = { value: number; width: number; height: number } | { fault: string; requirement?: string };

/**
 * The answer for "un-AI". No model in this build reverses an AI edit, so the state is always NO_DETERMINISTIC_OUTCOME.
 * A detector's value that the whole picture was generated is a sign: it is named in `edits`, and decides nothing.
 */
export function unAiFinding(looked?: Looked): Finding {
  const base = { way: 'W8', operation: 'un-ai', state: 'NO_DETERMINISTIC_OUTCOME' } as const;
  if (!looked || 'fault' in looked) {
    return {
      ...base,
      condition:
        (looked
          ? `The detector of signs of full generation could not be run (${looked.fault}). `
          : 'No trained model looked at this file for AI: the detector of signs of full generation reads a decoded picture and was not run. ') +
        'This build carries no model that finds an AI edit and reverses it. Nothing was looked for, so this says nothing about whether AI was used.',
      evidence: [...NO_AI_REVERSAL, `Full generation: ${MODELS.detector.title} gives a score, which proves nothing; it was not run for this file.`],
      requirement:
        (looked?.requirement ? `${looked.requirement} ` : '') +
        "The authors of a reversal model for AI retouching publishing its weights under a licence that allows this use; or the file's own record or the generator's mark (ways W5 and W10); or the picture as it was before, from the person who sent it.",
    };
  }
  const value = looked.value.toFixed(3);
  const evidence = [
    `${MODELS.detector.title}, file SHA-256 ${MODELS.detector.sha256}.`,
    `It read the whole ${looked.width} by ${looked.height} picture as its centre square, reduced to ${DETECTOR_SIDE} by ${DETECTOR_SIDE}, and gave ${value} that it was generated (0 to 1).`,
    RUNTIME_LINE,
    DETECTOR_MEASURED,
    DETECTOR_LIMITS,
    ...NO_AI_REVERSAL,
  ];
  if (looked.value >= SIGN_FROM) {
    return {
      ...base,
      condition:
        `A trained detector reads signs that this whole picture was made by a generator: ${value} on its scale of 0 to 1 (counted from ${SIGN_FROM}). ` +
        'That is a sign, not proof: photographs are sometimes scored high. Nothing is returned, and it is not proof of who sent the picture or who is in it.',
      evidence,
      requirement: PROOF,
      edits: [
        {
          kind: 'signs of full generation (a score, not proof)',
          where: `the whole ${looked.width} by ${looked.height} picture, read as its centre square reduced to ${DETECTOR_SIDE} by ${DETECTOR_SIDE}`,
          measure: `the detector gives ${value} that the picture was generated (0 to 1; counted from ${SIGN_FROM})`,
        },
      ],
    };
  }
  return {
    ...base,
    condition:
      `A trained detector looked for signs that this whole picture was made by a generator and found none it counts: ${value} on its scale of 0 to 1 (counted from ${SIGN_FROM}). ` +
      'That is not proof that it is a photograph: the detector misses about a third of the pictures of recent generators, and it does not look for an AI edit inside a photograph.',
    evidence,
    requirement: PROOF,
  };
}

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** The way, over whatever opens the models: the files beside the app on a device, a folder in a test. */
export function makeWay(opener: () => Promise<Models>): Way {
  return {
    id: 'W8',
    async probe(input: MediaInput): Promise<Finding[]> {
      let unAi = unAiFinding();
      if (input.container?.kind === 'video') {
        return [
          open(
            'A video is not read by this method yet: it works on one decoded picture, and this build has no source of decoded frames.',
            'A frame source in the app (decoded frames of the video, in order, as rasters); then each frame is judged as a picture. The builder of this app.',
          ),
          unAi,
        ];
      }
      if (!input.pixels) {
        return [open('This platform did not decode the picture, so no model could look at it.', 'The app in a web view, which decodes pictures.'), unAi];
      }
      let picture: Raster;
      try {
        picture = await input.pixels();
      } catch (error) {
        const code = (error as { code?: unknown }).code;
        return [
          open(
            `The picture could not be decoded on this device (${typeof code === 'string' ? `${code}: ` : ''}${message(error)}), so no model could look at it.`,
            'The same picture in a format and size this device decodes; or a device that decodes it.',
          ),
          unAi,
        ];
      }
      let models: Models;
      try {
        models = await opener();
      } catch (error) {
        const requirement = error instanceof Unavailable ? error.requirement : 'A device on which the runtime starts.';
        return [open(`The trained model could not be started: ${message(error)}.`, requirement), unAi];
      }
      try {
        // The detector first: it is small, and its answer stands whatever happens to the large models after it.
        try {
          unAi = unAiFinding({ value: await readGeneration(picture, models), width: picture.width, height: picture.height });
        } catch (error) {
          unAi = unAiFinding({ fault: message(error), requirement: error instanceof Unavailable ? error.requirement : undefined });
        }
        return [unfilterFinding(await read(picture, models), picture), unAi];
      } catch (error) {
        if (error instanceof Unavailable) return [open(`The trained model could not be run: ${error.message}.`, error.requirement), unAi];
        return [
          open(
            `The trained model could not be run to its end on this device (${message(error)}). Nothing is returned.`,
            'A device with more free memory (one model needs about 400 MB while it runs); or the picture as it was before, from the person who sent it.',
          ),
          unAi,
        ];
      } finally {
        await models.release().catch(() => undefined);
      }
    },
  };
}

export const way: Way = makeWay(() => openModels(webAssets()));
