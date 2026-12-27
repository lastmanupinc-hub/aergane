// The fixed files the end-to-end run and the integration test put in front of fishifry. Every byte is built here;
// nothing is random and nothing is read from disk. The JPEGs follow W2's test vectors (a structurally whole JPEG,
// a Dynamic Depth record whose last item is marked "Original"), the DNG follows W4's (a 4 by 4 RGGB mosaic of one
// flat colour, with one rendered preview), the folder follows W6's (a Takeout edit pair with its sidecar).

import { D50, D65, SRGB_TO_XYZ_D50, XYZ_D50_TO_SRGB, adapt, mul } from '../../src/ways/W4/color.ts';

const encoder = new TextEncoder();
const utf8 = (text: string): Uint8Array => encoder.encode(text);

function join(...parts: (Uint8Array | number[])[]): Uint8Array {
  const arrays = parts.map((part) => (part instanceof Uint8Array ? part : Uint8Array.from(part)));
  const out = new Uint8Array(arrays.reduce((total, array) => total + array.length, 0));
  let at = 0;
  for (const array of arrays) {
    out.set(array, at);
    at += array.length;
  }
  return out;
}

// ---------- JPEG ----------

const be16 = (value: number): number[] => [(value >> 8) & 255, value & 255];

function segment(marker: number, payload: Uint8Array): Uint8Array {
  return join([0xff, marker, ...be16(payload.length + 2)], payload);
}

/** A structurally whole JPEG: SOI, the given APP segments, SOF0, SOS, scan data, EOI. */
function jpeg(width: number, height: number, app: Uint8Array[], scan: number[]): Uint8Array {
  return join(
    [0xff, 0xd8],
    ...app,
    segment(0xc0, Uint8Array.from([8, ...be16(height), ...be16(width), 1, 1, 0x11, 0])),
    segment(0xda, Uint8Array.from([1, 1, 0, 0, 63, 0])),
    scan,
    [0xff, 0xd9],
  );
}

const xmpSegment = (xml: string): Uint8Array => segment(0xe1, join(utf8('http://ns.adobe.com/xap/1.0/\0'), utf8(xml)));

/** A Dynamic Depth record: the primary picture, a depth map, and a third item whose camera image is marked `semantic`. */
function dynamicDepth(depthLength: number, originalLength: number, semantic: string): string {
  return (
    '<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>' +
    '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
    '<rdf:Description rdf:about="" xmlns:Device="http://ns.google.com/photos/dd/1.0/device/"' +
    ' xmlns:Container="http://ns.google.com/photos/dd/1.0/container/" xmlns:Item="http://ns.google.com/photos/dd/1.0/item/"' +
    ' xmlns:Camera="http://ns.google.com/photos/dd/1.0/camera/" xmlns:Image="http://ns.google.com/photos/dd/1.0/image/">' +
    '<Device:Container><Container:Directory><rdf:Seq>' +
    '<rdf:li rdf:parseType="Resource"><Container:Item Item:DataURI="primary_image" Item:Mime="image/jpeg"/></rdf:li>' +
    `<rdf:li rdf:parseType="Resource"><Container:Item Item:DataURI="android/depthmap" Item:Length="${depthLength}" Item:Mime="image/png"/></rdf:li>` +
    `<rdf:li rdf:parseType="Resource"><Container:Item Item:DataURI="android/original_image" Item:Length="${originalLength}" Item:Mime="image/jpeg"/></rdf:li>` +
    '</rdf:Seq></Container:Directory></Device:Container>' +
    '<Device:Cameras><rdf:Seq><rdf:li rdf:parseType="Resource"><Device:Camera rdf:parseType="Resource">' +
    `<Camera:Image Image:ItemSemantic="${semantic}" Image:ItemURI="android/original_image"/>` +
    '</Device:Camera></rdf:li></rdf:Seq></Device:Cameras>' +
    '</rdf:Description>' +
    '</rdf:RDF></x:xmpmeta>' +
    '<?xpacket end="w"?>'
  );
}

/** The picture the Dynamic Depth file carries as its "Original" item. The saved output must equal these bytes. */
export const EMBEDDED_ORIGINAL: Uint8Array = jpeg(64, 48, [], [0xaa, 0xbb, 0xff, 0x00, 0xcc]);
const DEPTH = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5]);

export const PLAIN_JPEG: Uint8Array = jpeg(640, 480, [], [0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56]);

export const DEPTH_JPEG: Uint8Array = join(
  jpeg(640, 480, [xmpSegment(dynamicDepth(DEPTH.length, EMBEDDED_ORIGINAL.length, 'Original'))], [0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56]),
  DEPTH,
  EMBEDDED_ORIGINAL,
);

export const NOT_MEDIA: Uint8Array = utf8('These are notes, not a picture and not a video.\n');

// ---------- MP4 ----------

const be32 = (value: number): number[] => [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];

function box(type: string, ...content: (Uint8Array | number[])[]): Uint8Array {
  const body = join(...content);
  return join(be32(body.length + 8), utf8(type), body);
}

const FTYP = box('ftyp', utf8('isom'), be32(0x200), utf8('isommp42'));
/** A movie box with one video track: a handler box inside a media box inside a track box. */
const MOOV = box(
  'moov',
  box('mvhd', new Uint8Array(100)),
  box('trak', box('tkhd', new Uint8Array(84)), box('mdia', box('hdlr', be32(0), be32(0), utf8('vide'), new Uint8Array(12), [0]))),
);

/** A structurally whole MP4: file type, movie box with one video track, eight bytes of media data. */
export const PLAIN_MP4: Uint8Array = join(FTYP, MOOV, box('mdat', [1, 2, 3, 4, 5, 6, 7, 8]));

/**
 * A video too large to hold in memory, never built: file type, one media data box of `mediaBytes` (64-bit size),
 * then the movie box. Bytes are made on request; the media data is a fixed pattern. `reads` records every range asked.
 */
export function hugeMp4(mediaBytes: number): {
  size: number;
  reads: { offset: number; length: number }[];
  read(offset: number, length: number): Promise<Uint8Array>;
} {
  const mdatHeader = join([0, 0, 0, 1], utf8('mdat'), be32(Math.floor((mediaBytes + 16) / 2 ** 32)), be32((mediaBytes + 16) % 2 ** 32));
  const head = join(FTYP, mdatHeader);
  const tailAt = head.length + mediaBytes;
  const size = tailAt + MOOV.length;
  const reads: { offset: number; length: number }[] = [];
  return {
    size,
    reads,
    async read(offset: number, length: number): Promise<Uint8Array> {
      const start = Math.min(Math.max(0, Math.floor(offset)), size);
      const end = Math.min(size, start + Math.max(0, Math.floor(length)));
      reads.push({ offset: start, length: end - start });
      const out = new Uint8Array(end - start);
      for (let i = 0; i < out.length; i += 1) {
        const at = start + i;
        out[i] = at < head.length ? (head[at] as number) : at < tailAt ? at % 251 : (MOOV[at - tailAt] as number);
      }
      return out;
    },
  };
}

// ---------- DNG ----------

type Field = [tag: number, type: number, values: number[]];
const BYTE = 1, ASCII = 2, SHORT = 3, LONG = 4, RATIONAL = 5, SRATIONAL = 10;

/** A little-endian TIFF writer, enough for the one DNG below. */
class Tiff {
  bytes: number[] = [0x49, 0x49, 42, 0, 0, 0, 0, 0];

  int(value: number, size: number): number[] {
    const out: number[] = [];
    for (let i = 0; i < size; i += 1) out.push((value >>> (8 * i)) & 0xff);
    return out;
  }

  put(data: readonly number[]): number {
    if (this.bytes.length % 2) this.bytes.push(0);
    const at = this.bytes.length;
    for (const byte of data) this.bytes.push(byte);
    return at;
  }

  /** Writes a directory and returns its offset. Rationals are numerator, denominator pairs. */
  directory(fields: Field[]): number {
    const sorted = [...fields].sort((a, b) => a[0] - b[0]);
    const entries: number[] = [];
    for (const [tag, type, values] of sorted) {
      const size = type === SHORT ? 2 : type === LONG || type === RATIONAL || type === SRATIONAL ? 4 : 1;
      const data = values.flatMap((value) => this.int(value, size));
      const count = type === RATIONAL || type === SRATIONAL ? values.length / 2 : values.length;
      const value = data.length <= 4 ? [...data, 0, 0, 0, 0].slice(0, 4) : this.int(this.put(data), 4);
      entries.push(...this.int(tag, 2), ...this.int(type, 2), ...this.int(count, 4), ...value);
    }
    return this.put([...this.int(sorted.length, 2), ...entries, 0, 0, 0, 0]);
  }

  finish(first: number): Uint8Array {
    const out = Uint8Array.from(this.bytes);
    out.set(this.int(first, 4), 4);
    return out;
  }
}

const rational = (values: readonly number[]): number[] => values.flatMap((value) => [Math.round(value * 100_000_000), 100_000_000]);

export const DNG_WIDTH = 4;
export const DNG_HEIGHT = 4;
/** The flat colour of the mosaic, as 16-bit sensor values at the red, green and blue sites. */
export const DNG_COLOUR: readonly [number, number, number] = [51200, 25600, 6400];

/** A 4 by 4 RGGB mosaic of one flat colour, 16 bits, one strip, with one rendered preview. The camera sees linear sRGB. */
function mosaicDng(): Uint8Array {
  const tiff = new Tiff();
  const pattern = [0, 1, 1, 2];
  const samples: number[] = [];
  for (let y = 0; y < DNG_HEIGHT; y += 1) {
    for (let x = 0; x < DNG_WIDTH; x += 1) samples.push(DNG_COLOUR[pattern[(y & 1) * 2 + (x & 1)] as number] as number);
  }
  const strip = tiff.put(samples.flatMap((sample) => tiff.int(sample, 2)));
  const previewStrip = tiff.put([10, 20, 30]);
  const preview = tiff.directory([
    [254, LONG, [1]], [256, LONG, [1]], [257, LONG, [1]], [258, SHORT, [8, 8, 8]], [259, SHORT, [1]], [262, SHORT, [2]],
    [273, LONG, [previewStrip]], [277, SHORT, [3]], [278, LONG, [1]], [279, LONG, [3]],
  ]);
  return tiff.finish(
    tiff.directory([
      [254, LONG, [0]],
      [256, LONG, [DNG_WIDTH]],
      [257, LONG, [DNG_HEIGHT]],
      [258, SHORT, [16]],
      [259, SHORT, [1]],
      [262, SHORT, [32803]],
      [271, ASCII, [...'Vector', '\0'].map((c) => c.charCodeAt(0))],
      [273, LONG, [strip]],
      [274, SHORT, [1]],
      [277, SHORT, [1]],
      [278, LONG, [DNG_HEIGHT]],
      [279, LONG, [samples.length * 2]],
      [330, LONG, [preview]],
      [33421, SHORT, [2, 2]],
      [33422, BYTE, pattern],
      [50706, BYTE, [1, 4, 0, 0]],
      [50713, SHORT, [1, 1]],
      [50714, LONG, [0]],
      [50717, LONG, [65535]],
      [50721, SRATIONAL, rational(mul(XYZ_D50_TO_SRGB, adapt(D65, D50)))],
      [50728, RATIONAL, rational([1, 1, 1])],
      [50778, SHORT, [21]],
      [50964, SRATIONAL, rational(SRGB_TO_XYZ_D50)],
    ]),
  );
}

export const MOSAIC_DNG: Uint8Array = mosaicDng();

// ---------- an export folder ----------

/** A small JPEG that differs from its neighbours in one byte. */
function smallJpeg(marker: number): Uint8Array {
  return Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, marker, 0xff, 0xd9]);
}

const SIDECAR = utf8(
  JSON.stringify({ title: 'IMG_0001.jpg', creationTime: { timestamp: '1714560000' }, photoTakenTime: { timestamp: '1714550000' } }),
);

/** The single files, by name. */
export const SINGLE: Readonly<Record<string, Uint8Array>> = {
  'clip.mp4': PLAIN_MP4,
  'notes.txt': NOT_MEDIA,
  'plain.jpg': PLAIN_JPEG,
  'portrait.jpg': DEPTH_JPEG,
  'shot.dng': MOSAIC_DNG,
};

/** The export folder, by path below the folder a person would choose. */
export const EXPORT_FOLDER: Readonly<Record<string, Uint8Array>> = {
  'Takeout/Google Photos/Photos from 2024/IMG_0001.jpg': smallJpeg(1),
  'Takeout/Google Photos/Photos from 2024/IMG_0001-edited.jpg': smallJpeg(2),
  'Takeout/Google Photos/Photos from 2024/IMG_0001.jpg.supplemental-metadata.json': SIDECAR,
  'Takeout/Google Photos/Photos from 2024/holiday.jpg': smallJpeg(3),
  'Takeout/Google Photos/Photos from 2023/IMG_0001.jpg': smallJpeg(4),
  'Takeout/archive_browser.html': utf8('<!doctype html><title>Archive</title>\n'),
};

export const EXPORT_EDITED = 'Takeout/Google Photos/Photos from 2024/IMG_0001-edited.jpg';
export const EXPORT_EARLIER = 'Takeout/Google Photos/Photos from 2024/IMG_0001.jpg';
