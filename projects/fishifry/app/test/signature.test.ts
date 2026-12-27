// Container signatures. Every vector is built here from bytes; nothing is read from disk and nothing is random.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { detect } from '../src/core/signature.ts';

function bytes(...parts: (number[] | string)[]): Uint8Array {
  const out: number[] = [];
  for (const part of parts) {
    if (typeof part === 'string') {
      for (let i = 0; i < part.length; i++) out.push(part.charCodeAt(i));
    } else {
      out.push(...part);
    }
  }
  return Uint8Array.from(out);
}

function ftyp(major: string, ...compatible: string[]): Uint8Array {
  const size = 16 + 4 * compatible.length;
  return bytes([0, 0, 0, size], 'ftyp', major, [0, 0, 0, 0], compatible.join(''), [0, 0, 0, 8], 'free');
}

function ebml(docType: string): Uint8Array {
  // EBMLVersion (42 86) = 1, then DocType (42 82).
  const body = bytes([0x42, 0x86, 0x81, 0x01], [0x42, 0x82, 0x80 | docType.length], docType);
  return bytes([0x1a, 0x45, 0xdf, 0xa3], [0x80 | body.length], Array.from(body), [0x18, 0x53, 0x80, 0x67]);
}

function accepted(head: Uint8Array, format: string, kind: string, mime: string): void {
  const detection = detect(head);
  assert.equal(detection.ok, true, detection.ok ? '' : detection.reason);
  if (!detection.ok) return;
  assert.equal(detection.container.format, format);
  assert.equal(detection.container.kind, kind);
  assert.equal(detection.container.mime, mime);
  assert.ok(detection.container.detail.length > 0);
}

function refused(head: Uint8Array, reason: RegExp): void {
  const detection = detect(head);
  assert.equal(detection.ok, false);
  if (detection.ok) return;
  assert.match(detection.reason, reason);
}

test('JPEG', () => {
  accepted(bytes([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10], 'JFIF', [0]), 'jpeg', 'picture', 'image/jpeg');
  accepted(bytes([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x08], 'Exif', [0, 0]), 'jpeg', 'picture', 'image/jpeg');
});

test('PNG', () => {
  accepted(bytes([0x89], 'PNG', [0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13], 'IHDR'), 'png', 'picture', 'image/png');
});

test('GIF', () => {
  accepted(bytes('GIF89a', [1, 0, 1, 0]), 'gif', 'picture', 'image/gif');
  accepted(bytes('GIF87a', [1, 0, 1, 0]), 'gif', 'picture', 'image/gif');
});

test('WebP', () => {
  accepted(bytes('RIFF', [0x24, 0, 0, 0], 'WEBP', 'VP8 '), 'webp', 'picture', 'image/webp');
  refused(bytes('RIFF', [0x24, 0, 0, 0], 'WAVE', 'fmt '), /match no picture or video/);
});

test('TIFF and DNG', () => {
  accepted(bytes('II', [0x2a, 0, 8, 0, 0, 0], [0, 0]), 'tiff', 'picture', 'image/tiff');
  accepted(bytes('MM', [0, 0x2a, 0, 0, 0, 8], [0, 0]), 'tiff', 'picture', 'image/tiff');
  // One directory entry: tag C612 (DNGVersion), type BYTE, count 4, value 1.4.0.0.
  accepted(
    bytes('MM', [0, 0x2a, 0, 0, 0, 8], [0, 1], [0xc6, 0x12, 0, 1, 0, 0, 0, 4, 1, 4, 0, 0], [0, 0, 0, 0]),
    'dng',
    'picture',
    'image/x-adobe-dng',
  );
  accepted(
    bytes('II', [0x2a, 0, 8, 0, 0, 0], [1, 0], [0x12, 0xc6, 1, 0, 4, 0, 0, 0, 1, 4, 0, 0], [0, 0, 0, 0]),
    'dng',
    'picture',
    'image/x-adobe-dng',
  );
});

test('HEIF, HEIC and AVIF', () => {
  accepted(ftyp('heic', 'mif1', 'heic'), 'heif', 'picture', 'image/heic');
  accepted(ftyp('mif1', 'mif1', 'heic'), 'heif', 'picture', 'image/heif');
  accepted(ftyp('avif', 'avif', 'mif1', 'miaf'), 'avif', 'picture', 'image/avif');
});

test('MP4, MOV and 3GPP', () => {
  accepted(ftyp('isom', 'isom', 'iso2', 'avc1', 'mp41'), 'mp4', 'video', 'video/mp4');
  accepted(ftyp('mp42', 'isom', 'mp42'), 'mp4', 'video', 'video/mp4');
  accepted(ftyp('qt  ', 'qt  '), 'mov', 'video', 'video/quicktime');
  accepted(ftyp('3gp4', 'isom', '3gp4'), 'mp4', 'video', 'video/3gpp');
  accepted(ftyp('3g2a', '3g2a'), 'mp4', 'video', 'video/3gpp2');
  // An unknown major brand is decided by the first known compatible brand.
  accepted(ftyp('XXXX', 'mp42'), 'mp4', 'video', 'video/mp4');
  accepted(ftyp('XXXX', 'isom', 'heic'), 'heif', 'picture', 'image/heic');
});

test('QuickTime movie without a file-type box', () => {
  accepted(bytes([0, 0, 0, 8], 'wide', [0, 0, 1, 0], 'mdat'), 'mov', 'video', 'video/quicktime');
  accepted(bytes([0, 0, 2, 0], 'moov', [0, 0, 0, 0x6c], 'mvhd'), 'mov', 'video', 'video/quicktime');
  refused(bytes([0, 0, 0, 3], 'moov'), /match no picture or video/);
});

test('ISO base media that is not a picture or video', () => {
  refused(ftyp('M4A ', 'M4A ', 'mp42', 'isom'), /an audio file/);
  refused(ftyp('abcd', 'efgh'), /no brand of a known picture or video format/);
  refused(bytes([0, 0, 0, 8], 'ftyp', 'isom', [0, 0, 0, 0]), /too short to name a brand/);
});

test('WebM and Matroska', () => {
  accepted(ebml('webm'), 'webm', 'video', 'video/webm');
  accepted(ebml('matroska'), 'matroska', 'video', 'video/x-matroska');
  refused(ebml('other'), /not WebM or Matroska/);
  refused(bytes([0x1a, 0x45, 0xdf, 0xa3], [0x84], [0x42, 0x86, 0x81, 0x01]), /without a DocType/);
});

test('bytes that are not a picture or video', () => {
  refused(new Uint8Array(0), /the file is empty/);
  refused(bytes('hello, world\n'), /match no picture or video/);
  refused(bytes('%PDF-1.7\n'), /match no picture or video/);
  refused(bytes('ID3', [4, 0, 0, 0, 0, 0, 0]), /match no picture or video/);
  refused(bytes('PK', [3, 4, 20, 0, 0, 0]), /match no picture or video/);
  refused(bytes([0xff, 0xd8]), /match no picture or video/);
});

test('the same bytes always give the same answer', () => {
  const vectors = [ftyp('heic', 'mif1'), ebml('webm'), bytes('hello'), bytes([0xff, 0xd8, 0xff, 0xdb])];
  for (const vector of vectors) {
    assert.deepEqual(detect(vector), detect(Uint8Array.from(vector)));
  }
});
