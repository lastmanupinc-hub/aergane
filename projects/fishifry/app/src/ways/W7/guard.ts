// Way W7: do the stored samples reach the raster unchanged?
//
// The platform decodes "the picture as the person sees it" (platform/pixels.ts): the engine applies the file's
// colour signalling, at 8 bits. That conversion leaves the same trace in the levels as a sender's tone edit would,
// so W7 would name the decoder's own work as an edit. And a format that stores with loss has already replaced the
// samples an edit wrote. This module reads the file's own bytes, through `input.read`, and says which of the two
// holds. Only when neither does are the kinds of edit that need the exact samples (tone, colour matrix, upscaling)
// looked for.
//
// It reads chunk headers only: a few short reads, whatever the size of the file.

import type { MediaInput } from '../../core/types.ts';

export interface Guard {
  /** True when the samples in the raster are the samples the file stores: no loss, no conversion by the decoder. */
  exact: boolean;
  /** True when the format stores with loss. */
  lossy: boolean;
  /** Why the samples are exact, or what stopped it, in words. */
  why: string;
}

type Source = Pick<MediaInput, 'read' | 'container'>;

/** The most chunks walked in one file. A fixed count: the walk ends whatever the file says. */
export const MAX_CHUNKS = 4096;

const ascii = (bytes: Uint8Array, at: number, length: number): string => {
  let text = '';
  for (let i = at; i < at + length && i < bytes.length; i += 1) text += String.fromCharCode(bytes[i]!);
  return text;
};

const be32 = (b: Uint8Array, at: number): number => b[at]! * 16777216 + b[at + 1]! * 65536 + b[at + 2]! * 256 + b[at + 3]!;
const le32 = (b: Uint8Array, at: number): number => b[at]! + b[at + 1]! * 256 + b[at + 2]! * 65536 + b[at + 3]! * 16777216;

const stop = (why: string, lossy = false): Guard => ({ exact: false, lossy, why });

/** PNG: the header's sample depth and colour type, and the colour chunks that come before the pixels. */
async function png(source: Source): Promise<Guard> {
  const seen = new Set<string>();
  let depth = -1;
  let colourType = -1;
  let at = 8;
  for (let n = 0; n < MAX_CHUNKS; n += 1) {
    const head = await source.read(at, 8);
    if (head.length < 8) return stop('the PNG file ends before its pixels');
    const length = be32(head, 0);
    const type = ascii(head, 4, 4);
    if (n === 0) {
      if (type !== 'IHDR' || length !== 13) return stop('the PNG file does not begin with its header');
      const header = await source.read(at + 8, 13);
      if (header.length < 13) return stop('the PNG file ends inside its header');
      depth = header[8]!;
      colourType = header[9]!;
    }
    if (type === 'IDAT') break;
    if (type === 'IEND') return stop('the PNG file holds no pixels');
    seen.add(type);
    at += 12 + length;
    if (n === MAX_CHUNKS - 1) return stop(`the PNG file holds more than ${MAX_CHUNKS} chunks before its pixels`);
  }
  if (colourType === 3) return stop('the PNG stores a palette of at most 256 colours; whoever made the palette chose its levels');
  if (depth !== 8) return stop(`the PNG stores ${depth} bits a sample, and the decoder brings them to 8`);
  if (colourType !== 0 && colourType !== 2 && colourType !== 4 && colourType !== 6) return stop(`the PNG states colour type ${colourType}`);
  if (seen.has('acTL')) return stop('the PNG is animated; the raster is one composed frame');
  if (seen.has('cICP')) return stop('the PNG carries a colour description (cICP chunk); the decoder converts the samples to sRGB');
  if (seen.has('iCCP')) return stop('the PNG carries a colour profile (iCCP chunk); the decoder converts the samples to sRGB');
  if (!seen.has('sRGB') && (seen.has('gAMA') || seen.has('cHRM'))) {
    return stop('the PNG states its own gamma or primaries (gAMA, cHRM chunk) and does not state sRGB; the decoder converts the samples');
  }
  return {
    exact: true,
    lossy: false,
    why: `PNG, 8 bits a sample, stored without loss, ${seen.has('sRGB') ? 'stated as sRGB' : 'no colour signalling'}: the decoder hands the stored samples over as they are`,
  };
}

/** WebP: which bitstream it holds (VP8 with loss, VP8L without), and the extended header's flags. */
async function webp(source: Source): Promise<Guard> {
  let at = 12;
  for (let n = 0; n < MAX_CHUNKS; n += 1) {
    const head = await source.read(at, 8);
    if (head.length < 8) return stop('the WebP file ends before its pixels');
    const type = ascii(head, 0, 4);
    const length = le32(head, 4);
    if (type === 'VP8 ') return stop('the WebP stores its pixels with loss (VP8)', true);
    if (type === 'VP8L') {
      return { exact: true, lossy: false, why: 'WebP without loss (VP8L), no colour profile: the decoder hands the stored samples over as they are' };
    }
    if (type === 'VP8X') {
      const flags = await source.read(at + 8, 1);
      if (flags.length < 1) return stop('the WebP file ends inside its header');
      if ((flags[0]! & 0x02) !== 0) return stop('the WebP is animated; the raster is one composed frame');
      if ((flags[0]! & 0x20) !== 0) return stop('the WebP carries a colour profile (ICCP chunk); the decoder converts the samples to sRGB');
    }
    if (type === 'ANIM' || type === 'ANMF') return stop('the WebP is animated; the raster is one composed frame');
    if (type === 'ICCP') return stop('the WebP carries a colour profile (ICCP chunk); the decoder converts the samples to sRGB');
    at += 8 + length + (length % 2);
  }
  return stop(`the WebP file holds more than ${MAX_CHUNKS} chunks before its pixels`);
}

/**
 * Reads the file's own statement of how its samples are stored. Never throws: a file that cannot be read gives a
 * guard that is not exact, saying so.
 */
export async function readGuard(source: Source): Promise<Guard> {
  const format = source.container?.format;
  try {
    switch (format) {
      case 'png':
        return await png(source);
      case 'webp':
        return await webp(source);
      case 'jpeg':
        return stop('JPEG stores its pixels with loss: each 8 x 8 block was rounded, which replaces the samples an edit wrote', true);
      case 'heif':
      case 'avif':
        return stop(`${format === 'heif' ? 'HEIF' : 'AVIF'} as a rule stores its pixels with loss, and this build does not read whether this file did`, true);
      case 'gif':
        return stop('GIF stores a palette of at most 256 colours; whoever made the palette chose its levels');
      case undefined:
        return stop('the container of the file was not stated');
      default:
        return stop(`this build does not read how a ${format} file stores its samples`);
    }
  } catch (error) {
    return stop(`the file's own bytes could not be read (${error instanceof Error ? error.message : String(error)})`);
  }
}
