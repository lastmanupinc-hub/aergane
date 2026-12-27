// Way W7: from a received picture alone, find an edit by fixed mathematics (no trained model) and reverse it.
//
// What it returns is a reversal (F-0010): an estimate of the picture before the edit, never called the original.
// The earlier proofs stand (test/W7.identifiability, W7.non-injective, W7.un-ai): many earlier pictures lead to the
// same file. So W7 answers only when it can name the edit, where it is and what was measured; it returns nothing
// when it finds nothing; and the same file gives the same bytes.
//
// Built so far: kind 1, tone maps (tone.ts); kind 9, an upscale by interpolation (upscale.ts). The kinds of edit, which of them fixed mathematics can find and
// reverse, and the sources are in the W7 facts (tandem/W7/facts/F-0001).

import { reversalOutput } from '../../core/reversal.ts';
import type { EditFound, Finding, MediaInput, Method, Operation, Raster, Way } from '../../core/types.ts';
import { readGuard } from './guard.ts';
import { rasterFault } from './raster.ts';
import { findTone, reverseTone } from './tone.ts';
import { findUpscale, reverseUpscale } from './upscale.ts';

/** The method every reversal of W7 names. No weights: there is no model. */
export const METHOD: Method = { name: 'W7 fixed mathematics', version: '1' };

/** After an edit is reversed W7 looks again, this many times at most: the edit applied last is found first. */
export const MAX_ROUNDS = 4;

/** What this build of W7 looks for, in the words of a finding. */
export const LOOKED_FOR =
  'tone maps applied to 8-bit samples: a stretch by a gain above 1 (brightness, exposure, contrast, levels, a channel gain such as warm or cool) and a gamma from a fixed list; and an upscale of the whole picture by interpolation (4, 3, 2 or 3/2 times; nearest, linear or cubic)';

/** What no fixed mathematics finds or reverses, in the words of a finding (W7 facts F-0001). */
export const NOT_IN_THE_SAMPLES =
  'skin smoothing, blur, face or body reshaping, stickers and other overlays, a crop or a mirror leave nothing in the samples that fixed mathematics can reverse: what they removed or covered was not kept';

const WAY = 'W7';

const EARLIER =
  "The picture as it was before any filter, or the file's own record of its edits. Whoever took or edited the photo holds them.";

function unsettled(operation: Operation, condition: string, evidence: string[], requirement: string, edits?: EditFound[]): Finding {
  const finding: Finding = { way: WAY, operation, state: 'NO_DETERMINISTIC_OUTCOME', condition, evidence, requirement };
  if (edits !== undefined && edits.length > 0) finding.edits = edits;
  return finding;
}

function unAi(): Finding {
  return unsettled(
    'un-ai',
    'Fixed mathematics cannot say what a picture was before an AI edit, or whether it was generated: the earlier content of a filled or generated region is not in the samples, and a captured and a generated history both fit every picture.',
    ['proof by execution: test/W7.un-ai.test.ts'],
    "The file's own record of how it was made, a mark its generator put in, or the earlier picture itself. The sender or the tool that made the file holds them.",
  );
}

function video(operation: Operation, detail: string): Finding {
  return unsettled(
    operation,
    'W7 measures decoded pixels, and for a video this build has no frame source (the decoded frames in order, with their times) and no fixed encoder that writes reversed frames so that the same file gives the same bytes.',
    [
      `container: ${detail}`,
      'every video codec in use stores with loss, which replaces the samples a tone edit wrote; of the kinds fixed mathematics can reverse, only sharpening could still be measured, frame by frame',
    ],
    'A frame source and a fixed video encoder inside fishifry. Its builders hold that, not the sender.',
  );
}

function words(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function unfilter(input: MediaInput): Promise<Finding> {
  if (typeof input.pixels !== 'function') {
    return unsettled(
      'unfilter',
      'W7 measures decoded pixels, and where fishifry runs now there is no decoder to hand them over.',
      ['the platform set no pixel source for this file'],
      'fishifry running in the app on a phone, or in a browser: there the engine decodes the picture.',
    );
  }
  let raster: Raster;
  try {
    raster = await input.pixels();
  } catch (error) {
    const code = error instanceof Error ? (error as { code?: unknown }).code : undefined;
    return unsettled(
      'unfilter',
      `W7 measures decoded pixels, and this file gave none: ${words(error)}.`,
      [`refusal of the pixel source: ${typeof code === 'string' ? code : 'not named'}`],
      'The same picture as a file this device decodes (PNG, JPEG, WebP), within the size this build decodes. Whoever holds the file can save it so.',
    );
  }
  const fault = rasterFault(raster);
  if (fault !== undefined) {
    return unsettled('unfilter', `W7 measures decoded pixels, and ${fault}.`, ['the pixel source handed over something that is not a raster'], 'A corrected pixel source. This is a defect in fishifry, not a property of the file.');
  }

  const guard = await readGuard(input);
  const size = `picture: ${raster.width} x ${raster.height} pixels`;
  if (!guard.exact) {
    return unsettled(
      'unfilter',
      `W7 did not look for a tone edit or an upscale in this file: ${guard.why}. What is left in such a file is not proof that nothing was done.`,
      [`how the file stores its samples: ${guard.why}`, size, `what W7 looks for where the stored samples are exact: ${LOOKED_FOR}`, NOT_IN_THE_SAMPLES],
      guard.lossy
        ? 'The same photo stored without loss after its edits: a PNG, or the photo sent "as a file" or "as a document" instead of as a compressed picture. The sender holds that. Or the picture as it was before any filter; whoever took it holds that.'
        : EARLIER,
    );
  }

  const edits: EditFound[] = [];
  const stopped: string[] = [];
  let current = raster;
  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    // The edit applied last is found first: a tone map over an upscale shows as a tone map, an upscale over a
    // tone map as an upscale (its interpolated samples fill the levels the map left empty).
    const tone = findTone(current);
    if (tone.state === 'found') {
      edits.push(...tone.edits);
      current = reverseTone(current, tone.channels);
      continue;
    }
    const upscale = findUpscale(current);
    if (upscale.state === 'found') {
      edits.push(...upscale.edits);
      current = reverseUpscale(upscale.found);
      continue;
    }
    stopped.push(tone.state === 'none' ? `tone: looked, not found: ${tone.why}` : `tone: not looked for: ${tone.why}`);
    stopped.push(upscale.state === 'none' ? `upscale: looked, not found: ${upscale.why}` : `upscale: not looked for: ${upscale.why}`);
    break;
  }

  if (edits.length === 0) {
    return unsettled(
      'unfilter',
      'W7 found no edit in the pixels that fixed mathematics can reverse. That is not proof that the picture is unedited.',
      [`how the file stores its samples: ${guard.why}`, size, `looked for: ${LOOKED_FOR}`, ...stopped, NOT_IN_THE_SAMPLES],
      EARLIER,
    );
  }

  return {
    way: WAY,
    operation: 'unfilter',
    state: 'DETERMINISTIC_COMPLIANCE',
    basis: 'reversal',
    condition:
      `W7 found ${edits.length === 1 ? 'an edit' : `${edits.length} edits`} in the pixels and reversed ${edits.length === 1 ? 'it' : 'them'}: ${edits.map((edit) => edit.kind).join('; ')}. ` +
      'What is returned is an estimate of the picture before, not the original, and not proof of who is in it.',
    evidence: [
      `how the file stores its samples: ${guard.why}`,
      size,
      ...(current.width !== raster.width ? [`picture returned: ${current.width} x ${current.height} pixels, the size before the upscale`] : []),
      ...edits.map((edit, at) => `found and reversed${edits.length > 1 ? ` (${at + 1}, the last applied first)` : ''}: ${edit.kind}; ${edit.where}`),
      `method: ${METHOD.name} ${METHOD.version}; fixed arithmetic, no trained model, no random draw, no clock: the same file gives the same bytes`,
      'an estimate: other earlier pictures lead to the same file (proof by execution: test/W7.identifiability.test.ts)',
      NOT_IN_THE_SAMPLES,
    ],
    edits,
    method: METHOD,
    output: reversalOutput(current, METHOD, edits),
  };
}

export const way: Way = {
  id: WAY,
  async probe(input: MediaInput): Promise<Finding[]> {
    const container = input.container;
    if (container?.kind === 'video') return [video('unfilter', container.detail), video('un-ai', container.detail)];
    return [await unfilter(input), unAi()];
  },
};
