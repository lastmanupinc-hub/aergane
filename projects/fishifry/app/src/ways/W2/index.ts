// Way W2, embedded original: the file itself still carries pre-edit data.
//
// COMPLIANCE is returned in exactly one case: a JPEG whose Dynamic Depth 1.0 record marks an embedded picture
// with Image:ItemSemantic "Original" and whose container directory locates that picture's bytes in the file.
// Everything else W2 can see (Exif thumbnail, MP images, Motion Photo and gain-map items, a GImage property,
// HEIF item structure, TIFF/DNG directories, movie tracks, trailing bytes) is named as evidence under
// NO_DETERMINISTIC_OUTCOME, because no specification read for it says the item is an earlier state.
// W2 reads no statement about AI, so its answer for un-AI is never COMPLIANCE.

import { HEAD_LENGTH, detect } from '../../core/signature.ts';
import type { Finding, MediaInput, Operation, Way } from '../../core/types.ts';
import { Reader, count, matchesMime, startsWithAscii } from './bytes.ts';
import { heifStructure, movieStructure } from './isobmff.ts';
import { exifThumbnail, mpIndex, walkJpeg } from './jpeg.ts';
import type { ExifThumbnail, MpImage } from './jpeg.ts';
import { tiffStructure } from './tiff.ts';
import { jpegXmp } from './xmp.ts';
import type { Directory } from './xmp.ts';

const ID = 'W2';

const QUOTE_ORIGINAL =
  'Dynamic Depth 1.0, Image:ItemSemantic "Original": "Indicates that the media item is an original version of ' +
  'the primary image, such as an unfiltered color image that may be used to render a depth effect."';
const QUOTE_PRIMARY =
  'Dynamic Depth 1.0, Profile Depth Photo: "the primary image is the presentation or display-ready copy of the image."';

const NEED_PICTURE =
  'An embedded item that the file\'s own record marks as the original (for example a Dynamic Depth container ' +
  'whose Image has ItemSemantic "Original"), or the original kept by the camera, app or person that made this file.';
const NEED_VIDEO =
  'The video as it was before the filter or AI step: the original kept by the camera, app or person that made this file.';
const NEED_AI =
  'A statement in the file\'s own record of what was applied and by what (a declared or signed history), ' +
  'or the original kept by the camera, app or person that made this file.';

function unsettled(operation: Operation, condition: string, evidence: string[], requirement: string): Finding {
  return { way: ID, operation, state: 'NO_DETERMINISTIC_OUTCOME', condition, evidence, requirement };
}

/** The same structural refusal for both operations; the un-AI one adds that W2 reads no statement about AI. */
function both(condition: string, evidence: string[], requirement: string): Finding[] {
  return [
    unsettled('unfilter', condition, evidence, requirement),
    unsettled(
      'un-ai',
      `${condition} W2 reads no statement about AI in any container.`,
      evidence,
      requirement === NEED_VIDEO ? NEED_VIDEO : `${requirement} For the AI step: ${NEED_AI}`,
    ),
  ];
}

interface Located {
  offset: number;
  length: number;
}

/** Where each directory item's bytes are, by the rule both specifications give: the primary image, its Padding, then each secondary Length in order. */
function locate(directory: Directory, primaryEnd: number): (Located | undefined)[] {
  const out: (Located | undefined)[] = [{ offset: 0, length: primaryEnd }];
  let cursor = primaryEnd + (directory.items[0]?.padding ?? 0);
  let known = true;
  for (let i = 1; i < directory.items.length; i++) {
    const length = directory.items[i]?.length;
    if (!known || length === undefined) {
      known = false;
      out.push(undefined);
    } else if (length === 0) {
      out.push(out[i - 1]);
    } else {
      out.push({ offset: cursor, length });
      cursor += length;
    }
  }
  return out;
}

function place(where: Located | undefined): string {
  return where ? `${count(where.length)} at offset ${count(where.offset, '').trim()}` : 'position not given by the record';
}

async function probeJpeg(reader: Reader): Promise<Finding[]> {
  const walk = await walkJpeg(reader);
  if (!walk.ok) {
    return both(
      `W2 could not follow this JPEG to the end of its primary image: ${walk.problem}.`,
      [],
      'A complete copy of the file.',
    );
  }
  const evidence: string[] = [
    `primary image: JPEG${walk.width ? `, ${walk.width} x ${walk.height}` : ''}, ends at offset ${count(walk.end, '').trim()} of ${count(reader.size)}`,
  ];
  let accounted = walk.end;
  let embedded = false;

  let thumbnail: ExifThumbnail | undefined;
  let mp: MpImage[] | undefined;
  for (const segment of walk.app) {
    const head = await reader.bytes(segment.payloadOffset, 6);
    if (segment.marker === 0xe1 && thumbnail === undefined && startsWithAscii(head, 'Exif\0\0')) {
      thumbnail = await exifThumbnail(await reader.input.read(segment.payloadOffset, segment.payloadLength), segment.payloadOffset);
    }
    if (segment.marker === 0xe2 && mp === undefined && startsWithAscii(head, 'MPF\0')) {
      mp = mpIndex(await reader.input.read(segment.payloadOffset, segment.payloadLength), segment.payloadOffset);
    }
  }
  if (thumbnail) {
    embedded = true;
    evidence.push(
      `Exif thumbnail (1st IFD): JPEG${thumbnail.width ? `, ${thumbnail.width} x ${thumbnail.height}` : ''}, ${count(thumbnail.length)} at offset ${count(thumbnail.offset, '').trim()}. ` +
        'CIPA DC-008 defines a thumbnail as "A small image used to index the primary image"; it does not say when it was made.',
    );
  }
  if (mp) {
    embedded = embedded || mp.length > 1;
    mp.forEach((image, i) => {
      evidence.push(`MP image ${i + 1} of ${mp?.length}: ${image.typeName}, ${count(image.size)} at offset ${count(image.offset, '').trim()}`);
      accounted = Math.max(accounted, image.offset + image.size);
    });
    evidence.push('CIPA DC-007 defines these MP types only: primary image, large thumbnail, multi-frame image, undefined. None marks an earlier version.');
  }

  const xmp = await jpegXmp(reader, walk.app);
  evidence.push(...xmp.notes);
  const compliant: Finding[] = [];
  const originalsNamed: string[] = [];

  for (const directory of xmp.facts.directories) {
    embedded = embedded || directory.items.length > 1;
    const where = locate(directory, walk.end);
    const family = directory.family === 'dynamic-depth' ? 'Dynamic Depth' : 'Motion Photo format';
    directory.items.forEach((item, i) => {
      const label = directory.family === 'dynamic-depth' ? `DataURI "${item.dataUri ?? ''}"` : `Semantic "${item.semantic ?? ''}"`;
      evidence.push(`container item ${i + 1} of ${directory.items.length} (${family}): ${label}, ${item.mime ?? 'no Mime'}, ${place(where[i])}`);
      const w = where[i];
      if (w) accounted = Math.max(accounted, w.offset + w.length);
    });
    if (directory.family === 'gcontainer') {
      evidence.push('Motion Photo format 1.0 defines the item semantics Primary and MotionPhoto, and Ultra HDR adds GainMap. None marks an earlier state of the picture.');
      continue;
    }

    for (const image of xmp.facts.images) {
      evidence.push(`Image element: ItemSemantic "${image.semantic ?? ''}", ItemURI "${image.uri ?? ''}"`);
      if (image.semantic !== 'Original') continue;
      const index = directory.items.findIndex((item) => item.dataUri !== undefined && item.dataUri === image.uri);
      const item = directory.items[index];
      const at = where[index];
      if (index < 0 || !item) {
        evidence.push(`an Image is marked Original, but no container item has the DataURI "${image.uri ?? ''}"`);
        continue;
      }
      if (index === 0) {
        evidence.push('the record marks the primary image itself as Original; no separate earlier picture is stored');
        continue;
      }
      if (!at) {
        evidence.push(`the Original item (container item ${index + 1}) cannot be located: a Length is missing from the directory`);
        continue;
      }
      const mime = item.mime ?? '';
      const head = await reader.bytes(at.offset, 16);
      const tail = await reader.bytes(at.offset + at.length - 2, 2);
      const inFile = at.offset + at.length <= reader.size;
      const jpeg = mime.toLowerCase() === 'image/jpeg' || mime.toLowerCase() === 'image/jpg';
      const whole = inFile && matchesMime(mime, head) && (!jpeg || (tail[0] === 0xff && tail[1] === 0xd9));
      if (!whole) {
        evidence.push(
          `the Original item (container item ${index + 1}, ${mime || 'no Mime'}) is not where the directory says: ` +
            (inFile ? 'the bytes there are not a whole picture of that type' : 'it would run past the end of the file') +
            '. The file was changed after the record was written.',
        );
        continue;
      }
      originalsNamed.push(`container item ${index + 1} ("${item.dataUri ?? ''}")`);
      compliant.push({
        way: ID,
        operation: 'unfilter',
        state: 'DETERMINISTIC_COMPLIANCE',
        condition:
          'The file\'s own record marks an embedded picture as the original version of the picture it displays, ' +
          'and that picture is stored whole inside the file.',
        evidence: [
          QUOTE_ORIGINAL,
          QUOTE_PRIMARY,
          `Image:ItemURI "${image.uri ?? ''}" names container item ${index + 1} of ${directory.items.length} (${mime})`,
          `item bytes: ${place(at)}; they begin and end as a whole ${mime} picture`,
        ],
        output: {
          bytes: (await reader.input.read(at.offset, at.length)).slice(),
          mime: jpeg ? 'image/jpeg' : mime.toLowerCase(),
          note: `The original version of the displayed picture, copied byte for byte from this file's Dynamic Depth container (item "${item.dataUri ?? ''}").`,
        },
      });
    }
  }

  if (xmp.facts.gimage) {
    embedded = true;
    const g = xmp.facts.gimage;
    evidence.push(
      `XMP property Data in the namespace http://ns.google.com/photos/1.0/image/ (GImage): ${xmp.facts.gimageMime ?? 'no Mime'}, about ${count(Math.floor((g.base64Length * 3) / 4))} when decoded. ` +
        'Google\'s published depth-map metadata reference defines GDepth and does not define this property, so the record does not say it is the original.',
    );
  }
  if (xmp.facts.hasGDepth) evidence.push('XMP GDepth:Data present: a depth map, not a picture');
  if (reader.size > accounted) {
    embedded = true;
    evidence.push(`${count(reader.size - accounted)} follow the last byte the record accounts for; no published format read by W2 describes them`);
  }

  if (compliant.length > 0) {
    return [
      ...compliant,
      unsettled(
        'un-ai',
        'The file\'s record marks an embedded original (returned under unfilter), but nothing W2 reads says whether what was applied after that original was computed by a trained model.',
        [QUOTE_ORIGINAL, `embedded original: ${originalsNamed.join(', ')}`],
        `${NEED_AI} If an AI step was among what was applied to the original, the unfilter output is also the picture before it.`,
      ),
    ];
  }
  const requirement =
    NEED_PICTURE + (xmp.facts.gimage ? ' For the GImage item: its publisher\'s own definition of that property.' : '');
  return both(
    embedded
      ? 'The file carries embedded data besides the picture it displays, but its own record does not mark any of it as an earlier state of that picture.'
      : 'The file embeds nothing besides the picture it displays.',
    evidence,
    requirement,
  );
}

async function probeHeif(reader: Reader): Promise<Finding[]> {
  const structure = await heifStructure(reader);
  const composed = structure.baseOf > 0 || (structure.derivedFrom > 0 && structure.primaryType === 'iovl');
  if (composed) {
    return both(
      'The picture this file displays is composed from other pictures stored in it, which therefore precede it; fishifry does not return one of them yet.',
      [
        ...structure.lines,
        'HEIF, as its authors at Nokia Technologies describe it: derived images allow non-destructive editing by "specifying a transformation operation that is applied to one or more input images"; an overlay (\'iovl\') puts input images "in indicated order and locations onto the canvas of the output image".',
      ],
      'A way W2 that returns the stored input picture. It needs the layer order from the text of ISO/IEC 23008-12 and a check of its output against a HEIF decoder. This is a gap in fishifry, not a property of the file.',
    );
  }
  return both(
    'The file\'s item structure names no stored picture as an earlier state of the one it displays.',
    [
      ...structure.lines,
      ...(structure.primaryType === 'grid' ? ['a \'grid\' primary item is the displayed picture\'s own tiles, not an earlier picture'] : []),
    ],
    NEED_PICTURE,
  );
}

async function probeTiff(reader: Reader): Promise<Finding[]> {
  const lines = await tiffStructure(reader);
  const several = lines.length > 2;
  return both(
    several
      ? 'The file holds more than one image directory or an embedded data tag, but W2 has not read the specification that says which of them, if any, the record marks as earlier.'
      : 'The file holds one image and nothing W2 can read marks an earlier state of it.',
    lines,
    several
      ? 'The text of the DNG specification (Adobe; ISO 12234-4) for the tags listed, read into W2; or the original kept by the camera or app that made this file. The first is a gap in fishifry, not a property of the file.'
      : NEED_PICTURE,
  );
}

async function probeMovie(reader: Reader): Promise<Finding[]> {
  return both(
    'Nothing W2 can read in this container marks any stored media as an earlier state of the video.',
    [
      ...(await movieStructure(reader)),
      'not read: the text of ISO/IEC 14496-12; W2 makes no claim from edit lists or alternate groups',
    ],
    NEED_VIDEO,
  );
}

export const way: Way = {
  id: ID,
  async probe(input: MediaInput): Promise<Finding[]> {
    let container = input.container;
    if (!container) {
      const detection = detect(await input.read(0, HEAD_LENGTH));
      if (!detection.ok) {
        return (['unfilter', 'un-ai'] as const).map((operation) => ({
          way: ID,
          operation,
          state: 'INVALID_INPUT' as const,
          condition: `Not a readable picture or video: ${detection.reason}.`,
          evidence: [],
        }));
      }
      container = detection.container;
    }
    const reader = new Reader(input);
    switch (container.format) {
      case 'jpeg':
        return probeJpeg(reader);
      case 'heif':
      case 'avif':
        return probeHeif(reader);
      case 'tiff':
      case 'dng':
        return probeTiff(reader);
      case 'mp4':
      case 'mov':
        return probeMovie(reader);
      default:
        return both(
          `W2 has no reader for this container (${container.format}); whether it can hold an earlier state was not researched.`,
          [`container: ${container.detail}`],
          `${container.kind === 'video' ? NEED_VIDEO : NEED_PICTURE} The missing reader is a limit of fishifry, not a property of the file.`,
        );
    }
  },
};
