// File names for the files fishifry hands over: returned originals, and reversals.

const EXTENSIONS: Readonly<Record<string, string>> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/tiff': 'tif',
  'image/x-adobe-dng': 'dng',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'image/avif': 'avif',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/3gpp': '3gp',
  'video/3gpp2': '3g2',
  'video/webm': 'webm',
  'video/x-matroska': 'mkv',
};

/**
 * `holiday.jpg`, way W2, image/jpeg -> `holiday.fishifry-W2.jpg`.
 * A reversal says what it is in its name too: `holiday.fishifry-W8-reversed-estimate.png`.
 */
export function outputName(sourceName: string, way: string, mime: string, reversal = false): string {
  const base = sourceName.replace(/\.[^./\\]*$/, '').replace(/[^\w.-]+/g, '_') || 'file';
  const extension = EXTENSIONS[mime] ?? 'bin';
  return `${base}.fishifry-${way}${reversal ? '-reversed-estimate' : ''}.${extension}`;
}
