// Way W4: sensor data developed by a fixed pipeline.
// It speaks only for DNG files: a picked one, or one fishifry's own camera has just captured (capture.ts).

import type { Finding, MediaInput, Operation, Way } from '../../core/types.ts';
import { CONTRACT, type CapturedInput } from './capture.ts';
import { PIPELINE, develop, readPlane } from './develop.ts';
import { type Reading, readDng } from './dng.ts';
import { encodePng } from '../../core/png.ts';
import { Malformed } from './tiff.ts';

export { captureStill, videoFindings } from './capture.ts';
export type { CaptureRecord, CapturedInput } from './capture.ts';

/** Above this many output pixels the pipeline makes one pixel per 2 by 2 cell instead of interpolating every pixel. */
export const BILINEAR_LIMIT = 24_000_000;

const OPERATIONS: Operation[] = ['unfilter', 'un-ai'];

function both(make: (operation: Operation) => Omit<Finding, 'way' | 'operation'>): Finding[] {
  return OPERATIONS.map((operation) => ({ way: 'W4', operation, ...make(operation) }));
}

const MOSAIC_HOLDER =
  'The sensor mosaic of the same shot. Only the device that took it could have kept one, at the moment of capture; ' +
  "fishifry's own camera asks the platform for it.";

async function probe(input: MediaInput): Promise<Finding[]> {
  const format = input.container?.format;
  if (format !== 'dng' && format !== 'tiff') return [];

  let found: Reading;
  try {
    found = await readDng(input);
  } catch (error) {
    if (!(error instanceof Malformed)) throw error;
    if (format !== 'dng') return []; // a TIFF this way cannot walk is not shown to be a DNG: nothing to say
    return both(() => ({
      state: 'INVALID_INPUT',
      condition: `This file starts as a DNG but its directories cannot be followed: ${error.message}.`,
      evidence: [`container: ${input.container?.detail ?? 'TIFF'}`],
      requirement: 'An intact copy of the file. Whoever made or sent it holds that.',
    }));
  }

  const reading = found;
  if (reading.kind === 'not-dng') return [];

  if (reading.kind === 'linear') {
    const evidence = [...reading.evidence];
    if (reading.apple) {
      evidence.push('Apple on its ProRAW files: "may be generated from multiple demosaiced exposures combined with image fusion" (WWDC21 session 10160)');
    }
    return both(() => ({
      state: 'NO_DETERMINISTIC_OUTCOME',
      condition:
        'The main image of this DNG is stored already demosaiced (LinearRaw): the device or a converter processed the sensor data before writing it. ' +
        'The sensor mosaic is not in this file, and the file does not say what that processing was.',
      evidence,
      requirement: MOSAIC_HOLDER,
    }));
  }

  const capture = (input as CapturedInput).capture;
  const contract = capture ? CONTRACT[capture.path] : undefined;

  if (reading.kind === 'unreadable-by-fishifry' && capture && contract) {
    // fishifry's own capture in an encoding the pipeline does not read: the sensor data itself is the answer, undeveloped.
    const bytes = new Uint8Array(input.size);
    for (let at = 0; at < input.size; at += 4 << 20) bytes.set(await input.read(at, Math.min(4 << 20, input.size - at)), at);
    return both((operation) => ({
      state: 'DETERMINISTIC_COMPLIANCE',
      condition:
        (operation === 'unfilter' ? 'No filter was ever applied' : 'No AI step is in this file after the sensor data') +
        ": fishifry took this picture through the platform's sensor path, and the file is returned as the platform wrote it. " +
        `fishifry's pipeline does not develop it into a viewable picture: ${reading.reason}.`,
      evidence: [`captured by fishifry on this device through ${capture.path}`, `${contract.words} (${contract.source})`, ...capture.details.map((line) => `reported by the device at capture: ${line}`), ...reading.evidence],
      output: { bytes, mime: 'image/x-adobe-dng', note: 'the sensor data as the platform wrote it (DNG), not developed' },
    }));
  }

  if (reading.kind === 'unreadable-by-fishifry') {
    return both(() => ({
      state: 'NO_DETERMINISTIC_OUTCOME',
      condition: `This DNG holds a sensor mosaic, but fishifry's pipeline does not read it: ${reading.reason}.`,
      evidence: reading.evidence,
      requirement: 'A fishifry pipeline that reads this encoding. This is a limit of fishifry, not a property of the file.',
    }));
  }

  if (reading.kind === 'undecided') {
    return both(() => ({
      state: 'NO_DETERMINISTIC_OUTCOME',
      condition: `This DNG cannot be developed without a guess: ${reading.reason}.`,
      evidence: reading.evidence,
      requirement: 'The DNG specification\'s rule for this case, held by Adobe; or a copy of the file written by a device this pipeline reads without it.',
    }));
  }

  // A mosaic the pipeline reads: develop it.
  const { raw, pipeline } = reading;
  let png: Uint8Array;
  let note: string;
  try {
    const plane = await readPlane(input, raw);
    const method = raw.crop.width * raw.crop.height > BILINEAR_LIMIT ? 'cell' : 'bilinear';
    const developed = develop(plane, raw, method);
    png = encodePng(developed.width, developed.height, developed.rgb);
    note =
      `${developed.width} by ${developed.height} PNG developed from the file's sensor mosaic by ${PIPELINE} ` +
      (method === 'bilinear' ? '(every pixel, missing colours averaged from neighbours)' : '(one pixel per 2 by 2 cell of the mosaic, nothing interpolated)');
  } catch (error) {
    if (!(error instanceof Malformed)) throw error;
    return both(() => ({
      state: 'INVALID_INPUT',
      condition: `This DNG's sensor data cannot be read: ${error.message}.`,
      evidence: reading.evidence,
      requirement: 'An intact copy of the file. Whoever made or sent it holds that.',
    }));
  }
  const output = { bytes: png, mime: 'image/png', note };
  const base = [...reading.evidence, ...pipeline.map((line) => `${PIPELINE}, ${line}`)];
  if (capture && contract) {
    const evidence = [
      `captured by fishifry on this device through ${capture.path}`,
      `${contract.words} (${contract.source})`,
      ...capture.details.map((line) => `reported by the device at capture: ${line}`),
      ...base,
    ];
    return [
      {
        way: 'W4',
        operation: 'unfilter',
        state: 'DETERMINISTIC_COMPLIANCE',
        condition:
          'No filter was ever applied: fishifry took this picture as sensor data and developed it with fixed arithmetic that adds no look. ' +
          "What the platform calls minimal processing before the sensor data reaches an app is the platform's own and is not removed.",
        evidence,
        output,
      },
      {
        way: 'W4',
        operation: 'un-ai',
        state: 'DETERMINISTIC_COMPLIANCE',
        condition:
          "No AI step is in this picture after the sensor data: fishifry asked for the platform's sensor path, which the platform defines as outside its " +
          'processed pipeline, and developed it with fixed arithmetic and no trained model. ' +
          "The proof is the platform's definition of that path, quoted in the evidence; the device maker's firmware below it cannot be inspected from an app.",
        evidence,
        output,
      },
    ];
  }

  return [
    {
      way: 'W4',
      operation: 'unfilter',
      state: 'DETERMINISTIC_COMPLIANCE',
      condition:
        "This file's own directory marks its main image as the camera sensor's colour mosaic. A filter is applied to a rendered picture, and rendering starts " +
        'from the mosaic, so the mosaic precedes every look given to this file, its own preview included. Returned: the mosaic developed with fixed arithmetic that adds no look.',
      evidence: [...base, 'not stated by the file: that nothing altered the mosaic before the file was written (a DNG carries no signature)'],
      output,
    },
    {
      way: 'W4',
      operation: 'un-ai',
      state: 'NO_DETERMINISTIC_OUTCOME',
      condition:
        'The picture returned under unfilter contains no AI step after the sensor mosaic: it is computed from the mosaic with fixed arithmetic and no trained model. ' +
        'What this file does not state is whether a trained model worked on the mosaic before the file was written; phones can merge or clean frames before saving a DNG.',
      evidence: base,
      requirement:
        'The capturing app\'s own statement of what it did before writing the mosaic, held by its maker; or a new capture with fishifry\'s camera, ' +
        "which takes the platform's sensor path itself.",
    },
  ];
}

export const way: Way = { id: 'W4', probe };
