// IPTC Digital Source Type as carried in XMP (Iptc4xmpExt:DigitalSourceType, IPTC Photo Metadata Standard).
// XMP is not signed: what is found here is a declaration, never proof.

import type { MediaInput } from '../../core/types.ts';

/** How much of the start and of the end of the file is searched for an XMP packet. */
export const XMP_WINDOW = 2 * 1024 * 1024;

const PATTERN = /DigitalSourceType\s*(?:=\s*["']|>\s*|\s+rdf:resource\s*=\s*["'])\s*(https?:\/\/[A-Za-z0-9._~:\/#-]+)/g;

function latin1(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return s;
}

/** The digital source type URIs declared in the file's XMP, in order of appearance, without repeats. */
export async function declaredSourceTypes(input: MediaInput): Promise<string[]> {
  const windows: Uint8Array[] = [await input.read(0, XMP_WINDOW)];
  if (input.size > XMP_WINDOW) {
    const start = Math.max(XMP_WINDOW - 256, input.size - XMP_WINDOW);
    windows.push(await input.read(start, input.size - start));
  }
  const found: string[] = [];
  for (const w of windows) {
    const text = latin1(w);
    if (!text.includes('DigitalSourceType')) continue;
    PATTERN.lastIndex = 0;
    for (let m = PATTERN.exec(text); m; m = PATTERN.exec(text)) {
      if (!found.includes(m[1]!)) found.push(m[1]!);
    }
  }
  return found;
}
