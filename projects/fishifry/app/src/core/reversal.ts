// What a reversal's file says about itself (F-0010, "What a reversal must meet", 3).
// A reversal is an earlier picture computed from the received file alone. It is an estimate, never called the
// original, and the file fishifry writes states that inside itself: made by fishifry, by which method, for which
// edits. A way that reverses an edit (W7, W8) builds its output here; the gate reads the same text back and counts a
// reversal whose file does not carry it as a failed way.

import { encodeRaster, pngText } from './png.ts';
import type { PngText } from './png.ts';
import type { EditFound, Method, Output, Raster } from './types.ts';

/** The value of the file's "Software" field. */
export const MADE_BY = 'fishifry';
/** The mime type of every reversal: written by the fixed encoder, so the same pixels give the same bytes. */
export const REVERSAL_MIME = 'image/png';
/** The word the screen, the note and the file all use. */
export const ESTIMATE = 'estimate';

/** A SHA-256 as the contract writes it: 64 hexadecimal digits, lower case. */
export const SHA256 = /^[0-9a-f]{64}$/;

const filled = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;

/** What is wrong with a method, in words; undefined when it is well formed. */
export function methodFault(method: unknown): string | undefined {
  if (typeof method !== 'object' || method === null) return 'a method is not an object';
  const m = method as Partial<Method>;
  if (!filled(m.name)) return 'a method has no name';
  if (!filled(m.version)) return 'a method has no version';
  if (m.weights !== undefined && (typeof m.weights !== 'string' || !SHA256.test(m.weights))) {
    return 'a method names weights that are not a SHA-256 (64 hexadecimal digits, lower case)';
  }
  return undefined;
}

/** What is wrong with a list of edits, in words; undefined when every edit names its kind, where and what was measured. */
export function editsFault(edits: unknown): string | undefined {
  if (!Array.isArray(edits)) return 'the edits are not a list';
  for (const edit of edits as Partial<EditFound>[]) {
    if (typeof edit !== 'object' || edit === null) return 'an edit is not an object';
    if (!filled(edit.kind)) return 'an edit names no kind';
    if (!filled(edit.where)) return 'an edit does not say where in the picture';
    if (!filled(edit.measure)) return 'an edit does not say what was measured';
  }
  return undefined;
}

/** The method in one line: name, version and, when a model was used, the SHA-256 of its weights. */
export function methodLine(method: Method): string {
  return `${method.name} ${method.version}` + (method.weights ? `, weights SHA-256 ${method.weights}` : '');
}

/** One edit in one line. */
export function editLine(edit: EditFound): string {
  return `${edit.kind}; where: ${edit.where}; measured: ${edit.measure}`;
}

/**
 * The statement a reversal's file carries in its "Description" field. Fixed by the method and the edits alone:
 * no clock, no device, no name of a person or file.
 */
export function reversalStatement(method: Method, edits: readonly EditFound[]): string {
  return [
    `Reversed (${ESTIMATE}) by ${MADE_BY}. This is not the original.`,
    'It is an earlier picture computed from a received file alone; other earlier pictures lead to the same file.',
    `Method: ${methodLine(method)}.`,
    'Edits found and reversed:',
    ...edits.map((edit, i) => `${i + 1}. ${editLine(edit)}`),
  ].join('\n');
}

/** The text fields of a reversal's file, in the order they are written. */
export function reversalText(method: Method, edits: readonly EditFound[]): PngText[] {
  return [
    { keyword: 'Software', text: MADE_BY },
    { keyword: 'Description', text: reversalStatement(method, edits) },
  ];
}

/** The note shown beside a reversal and kept with its output. */
export function reversalNote(method: Method): string {
  return (
    `Reversed (${ESTIMATE}): an earlier picture computed from the file you chose alone, by ${methodLine(method)}. ` +
    'It is not the original, and it is not proof of who is in the picture. The saved file says so inside.'
  );
}

/**
 * The output of a reversal: the reversed pixels as a PNG that states inside what it is, with its note.
 * The same pixels, method and edits give the same bytes. Throws when the method or the edits are not well formed,
 * or when no edit is named: no edit found means no reversal.
 */
export function reversalOutput(raster: Raster, method: Method, edits: readonly EditFound[]): Output {
  const fault = methodFault(method) ?? editsFault(edits);
  if (fault) throw new Error(fault);
  if (edits.length === 0) throw new Error('a reversal names at least one edit');
  return { bytes: encodeRaster(raster, reversalText(method, edits)), mime: REVERSAL_MIME, note: reversalNote(method) };
}

/**
 * What is wrong with a reversal's output, in words; undefined when the file says what the finding says.
 * The gate's check: a PNG whose "Software" field is fishifry and whose "Description" is the statement for exactly
 * this method and these edits, and a note that calls it an estimate.
 */
export function reversalFault(output: Output, method: Method, edits: readonly EditFound[]): string | undefined {
  if (output.mime !== REVERSAL_MIME) return `a reversal is written as ${REVERSAL_MIME} by the fixed encoder, not as ${output.mime}`;
  if (!output.note.toLowerCase().includes(ESTIMATE)) return `the note of a reversal does not call it an ${ESTIMATE}`;
  const fields = pngText(output.bytes);
  const field = (keyword: string) => fields.find((entry) => entry.keyword === keyword)?.text;
  if (field('Software') !== MADE_BY) return `the file of a reversal does not state that it was made by ${MADE_BY}`;
  if (field('Description') !== reversalStatement(method, edits)) {
    return 'the file of a reversal does not state that it is an estimate, by which method and for which edits';
  }
  return undefined;
}
