// Way W2 (embedded original) on vectors built here from bytes. Nothing is random; nothing is read from disk.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gate } from '../src/core/gate.ts';
import { fromBytes } from '../src/core/input.ts';
import type { Finding, GateResult } from '../src/core/types.ts';
import { way } from '../src/ways/W2/index.ts';
import { parseXml, readXmp } from '../src/ways/W2/xmp.ts';

// ---- builders ----

const enc = new TextEncoder();
const text = (s: string) => enc.encode(s);

function cat(...parts: (Uint8Array | number[])[]): Uint8Array {
  const arrays = parts.map((p) => (p instanceof Uint8Array ? p : Uint8Array.from(p)));
  const out = new Uint8Array(arrays.reduce((n, a) => n + a.length, 0));
  let at = 0;
  for (const a of arrays) {
    out.set(a, at);
    at += a.length;
  }
  return out;
}

const be16 = (n: number) => [(n >> 8) & 255, n & 255];
const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const le16 = (n: number) => [n & 255, (n >> 8) & 255];
const le32 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
/** A number as W2 prints it. */
const n = (x: number) => x.toLocaleString('en-US');

function segment(marker: number, payload: Uint8Array): Uint8Array {
  return cat([0xff, marker, ...be16(payload.length + 2)], payload);
}

/** A structurally whole JPEG: SOI, the given APP segments, SOF0, SOS, scan data, EOI. */
function jpeg(width: number, height: number, app: Uint8Array[] = [], scan: number[] = [0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56]): Uint8Array {
  return cat(
    [0xff, 0xd8],
    ...app,
    segment(0xc0, Uint8Array.from([8, ...be16(height), ...be16(width), 1, 1, 0x11, 0])),
    segment(0xda, Uint8Array.from([1, 1, 0, 0, 63, 0])),
    scan,
    [0xff, 0xd9],
  );
}

const xmpSegment = (xml: string) => segment(0xe1, cat(text('http://ns.adobe.com/xap/1.0/\0'), text(xml)));

function extendedSegment(guid: string, full: number, offset: number, portion: Uint8Array): Uint8Array {
  return segment(0xe1, cat(text('http://ns.adobe.com/xmp/extension/\0'), text(guid), be32(full), be32(offset), portion));
}

const RDF_OPEN = '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">';
const RDF_CLOSE = '</rdf:RDF></x:xmpmeta>';

/** Dynamic Depth in the attribute form Google's writers use. `semantic` is the Image:ItemSemantic of the last item. */
function dynamicDepthXmp(depthLength: number, originalLength: number | undefined, semantic: string): string {
  return (
    '<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>' +
    RDF_OPEN +
    '<rdf:Description rdf:about="" xmlns:Device="http://ns.google.com/photos/dd/1.0/device/"' +
    ' xmlns:Container="http://ns.google.com/photos/dd/1.0/container/" xmlns:Item="http://ns.google.com/photos/dd/1.0/item/"' +
    ' xmlns:Camera="http://ns.google.com/photos/dd/1.0/camera/" xmlns:Image="http://ns.google.com/photos/dd/1.0/image/">' +
    '<Device:Container><Container:Directory><rdf:Seq>' +
    '<rdf:li rdf:parseType="Resource"><Container:Item Item:DataURI="primary_image" Item:Mime="image/jpeg"/></rdf:li>' +
    `<rdf:li rdf:parseType="Resource"><Container:Item Item:DataURI="android/depthmap" Item:Length="${depthLength}" Item:Mime="image/png"/></rdf:li>` +
    `<rdf:li rdf:parseType="Resource"><Container:Item Item:DataURI="android/original_image"${originalLength === undefined ? '' : ` Item:Length="${originalLength}"`} Item:Mime="image/jpeg"/></rdf:li>` +
    '</rdf:Seq></Container:Directory></Device:Container>' +
    '<Device:Cameras><rdf:Seq><rdf:li rdf:parseType="Resource"><Device:Camera rdf:parseType="Resource">' +
    `<Camera:Image Image:ItemSemantic="${semantic}" Image:ItemURI="android/original_image"/>` +
    '</Device:Camera></rdf:li></rdf:Seq></Device:Cameras>' +
    '</rdf:Description>' +
    RDF_CLOSE +
    '<?xpacket end="w"?>'
  );
}

const ORIGINAL = jpeg(64, 48, [], [0xaa, 0xbb, 0xff, 0x00, 0xcc]);
const DEPTH = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5]);

async function run(name: string, bytes: Uint8Array): Promise<GateResult> {
  return gate(fromBytes(name, bytes), [way]);
}

function evidenceOf(findings: Finding[]): string {
  return findings.flatMap((f) => f.evidence).join('\n');
}

// ---- Dynamic Depth: the one case with proof ----

test('a Dynamic Depth JPEG whose record marks an embedded picture Original returns that picture, byte for byte', async () => {
  const primary = jpeg(640, 480, [xmpSegment(dynamicDepthXmp(DEPTH.length, ORIGINAL.length, 'Original'))]);
  const file = cat(primary, DEPTH, ORIGINAL);
  const result = await run('portrait.jpg', file);

  assert.equal(result.unfilter.state, 'DETERMINISTIC_COMPLIANCE');
  assert.equal(result.unfilter.deciding.length, 1);
  const finding = result.unfilter.deciding[0] as Finding;
  assert.equal(finding.way, 'W2');
  assert.deepEqual(finding.output?.bytes, ORIGINAL);
  assert.equal(finding.output?.mime, 'image/jpeg');
  assert.match(finding.evidence.join('\n'), /Image:ItemSemantic "Original": "Indicates that the media item is an original version of the primary image/);
  assert.match(finding.evidence.join('\n'), /names container item 3 of 3 \(image\/jpeg\)/);
  assert.match(finding.evidence.join('\n'), new RegExp(`${n(ORIGINAL.length)} bytes at offset ${n(primary.length + DEPTH.length)}`));

  // W2 reads no statement about AI: the same file is not settled for un-AI, and says why.
  assert.equal(result.unAi.state, 'NO_DETERMINISTIC_OUTCOME');
  assert.match((result.unAi.deciding[0] as Finding).condition, /computed by a trained model/);
  assert.ok((result.unAi.deciding[0] as Finding).requirement);
  assert.equal((result.unAi.deciding[0] as Finding).output, undefined);
});

test('the element form, other prefixes, namespaces without a trailing slash, Padding and a shared item are read the same way', async () => {
  const xml =
    RDF_OPEN +
    '<rdf:Description rdf:about="" xmlns:d="http://ns.google.com/photos/dd/1.0/device" xmlns:c="http://ns.google.com/photos/dd/1.0/container"' +
    ' xmlns:i="http://ns.google.com/photos/dd/1.0/item" xmlns:im="http://ns.google.com/photos/dd/1.0/image">' +
    '<d:Container rdf:parseType="Resource"><c:Directory><rdf:Seq>' +
    '<rdf:li><rdf:Description><i:Mime>image/jpeg</i:Mime><i:Padding>3</i:Padding><i:DataURI>primary_image</i:DataURI></rdf:Description></rdf:li>' +
    `<rdf:li><rdf:Description><i:Mime>image/jpeg</i:Mime><i:Length>${ORIGINAL.length}</i:Length><i:DataURI>shots/first &amp; only</i:DataURI></rdf:Description></rdf:li>` +
    '<rdf:li><rdf:Description><i:Mime>application/octet-stream</i:Mime><i:Length>0</i:Length><i:DataURI>shared</i:DataURI></rdf:Description></rdf:li>' +
    '</rdf:Seq></c:Directory></d:Container>' +
    '<d:Still rdf:parseType="Resource"><im:ItemSemantic>Original</im:ItemSemantic><im:ItemURI>shots/first &amp; only</im:ItemURI></d:Still>' +
    '</rdf:Description>' +
    RDF_CLOSE;
  const primary = jpeg(320, 240, [xmpSegment(xml)]);
  const result = await run('p.jpg', cat(primary, [0, 0, 0], ORIGINAL));
  assert.equal(result.unfilter.state, 'DETERMINISTIC_COMPLIANCE');
  assert.deepEqual((result.unfilter.deciding[0] as Finding).output?.bytes, ORIGINAL);
  assert.match(evidenceOf(result.unfilter.deciding), new RegExp(`at offset ${n(primary.length + 3)}`));
});

test('an item not marked Original is never returned, whatever its name says', async () => {
  const primary = jpeg(640, 480, [xmpSegment(dynamicDepthXmp(DEPTH.length, ORIGINAL.length, 'Primary'))]);
  const result = await run('p.jpg', cat(primary, DEPTH, ORIGINAL));
  assert.equal(result.unfilter.state, 'NO_DETERMINISTIC_OUTCOME');
  const finding = result.unfilter.deciding[0] as Finding;
  assert.equal(finding.output, undefined);
  assert.match(finding.evidence.join('\n'), /DataURI "android\/original_image"/);
  assert.match(finding.evidence.join('\n'), /ItemSemantic "Primary"/);
  assert.match(finding.condition, /does not mark any of it as an earlier state/);
});

test('an Original whose bytes are not where the directory says is refused, not guessed at', async () => {
  const primary = jpeg(640, 480, [xmpSegment(dynamicDepthXmp(DEPTH.length, ORIGINAL.length, 'Original'))]);
  // the depth item was cut out after the record was written: the directory now points into the wrong bytes
  const moved = await run('cut.jpg', cat(primary, ORIGINAL));
  assert.equal(moved.unfilter.state, 'NO_DETERMINISTIC_OUTCOME');
  assert.match(evidenceOf(moved.unfilter.deciding), /is not where the directory says: it would run past the end of the file/);

  const truncated = await run('short.jpg', cat(primary, DEPTH, ORIGINAL.subarray(0, ORIGINAL.length - 4), [1, 2, 3, 4]));
  assert.equal(truncated.unfilter.state, 'NO_DETERMINISTIC_OUTCOME');
  assert.match(evidenceOf(truncated.unfilter.deciding), /the bytes there are not a whole picture of that type/);

  const noLength = jpeg(640, 480, [xmpSegment(dynamicDepthXmp(DEPTH.length, undefined, 'Original'))]);
  const unknown = await run('nolength.jpg', cat(noLength, DEPTH, ORIGINAL));
  assert.equal(unknown.unfilter.state, 'NO_DETERMINISTIC_OUTCOME');
  assert.match(evidenceOf(unknown.unfilter.deciding), /cannot be located: a Length is missing/);
});

// ---- items that the record does not mark as earlier ----

test('Motion Photo and gain-map items are named as evidence and returned by nobody', async () => {
  const gain = jpeg(80, 60);
  const video = cat(be32(20), text('ftypisom'), be32(0), text('isom'), [9, 9, 9, 9]);
  const xml =
    RDF_OPEN +
    '<rdf:Description rdf:about="" xmlns:GCamera="http://ns.google.com/photos/1.0/camera/" xmlns:Container="http://ns.google.com/photos/1.0/container/"' +
    ' xmlns:Item="http://ns.google.com/photos/1.0/container/item/" GCamera:MotionPhoto="1"><Container:Directory><rdf:Seq>' +
    '<rdf:li rdf:parseType="Resource"><Container:Item Item:Mime="image/jpeg" Item:Semantic="Primary" Item:Length="0" Item:Padding="0"/></rdf:li>' +
    `<rdf:li rdf:parseType="Resource"><Container:Item Item:Mime="image/jpeg" Item:Semantic="GainMap" Item:Length="${gain.length}"/></rdf:li>` +
    `<rdf:li rdf:parseType="Resource"><Container:Item Item:Mime="video/mp4" Item:Semantic="MotionPhoto" Item:Length="${video.length}"/></rdf:li>` +
    '</rdf:Seq></Container:Directory></rdf:Description>' +
    RDF_CLOSE;
  const primary = jpeg(800, 600, [xmpSegment(xml)]);
  const result = await run('PXL_0001.MP.jpg', cat(primary, gain, video));
  for (const verdict of [result.unfilter, result.unAi]) {
    assert.equal(verdict.state, 'NO_DETERMINISTIC_OUTCOME');
    const e = evidenceOf(verdict.deciding);
    assert.match(e, new RegExp(`container item 2 of 3 \\(Motion Photo format\\): Semantic "GainMap", image/jpeg, ${n(gain.length)} bytes at offset ${n(primary.length)}`));
    assert.match(e, new RegExp(`Semantic "MotionPhoto", video/mp4, ${n(video.length)} bytes at offset ${n(primary.length + gain.length)}`));
    assert.match(e, /None marks an earlier state of the picture/);
    assert.doesNotMatch(e, /follow the last byte/);
  }
});

test('a GImage property in ExtendedXMP is reassembled by GUID and named, but the record does not call it the original', async () => {
  const guid = '0123456789ABCDEF0123456789ABCDEF';
  const extended = text(
    RDF_OPEN + `<rdf:Description xmlns:GImage="http://ns.google.com/photos/1.0/image/" GImage:Data="${'QUJD'.repeat(300)}"/>` + RDF_CLOSE,
  );
  const half = 500;
  const standard =
    RDF_OPEN +
    `<rdf:Description rdf:about="" xmlns:xmpNote="http://ns.adobe.com/xmp/note/" xmlns:GImage="http://ns.google.com/photos/1.0/image/" xmlns:GDepth="http://ns.google.com/photos/1.0/depthmap/" xmpNote:HasExtendedXMP="${guid}" GImage:Mime="image/jpeg" GDepth:Data="AAAA"/>` +
    RDF_CLOSE;
  const file = jpeg(1024, 768, [
    xmpSegment(standard),
    extendedSegment(guid, extended.length, 0, extended.subarray(0, half)),
    extendedSegment('F'.repeat(32), 10, 0, text('0123456789')),
    extendedSegment(guid, extended.length, half, extended.subarray(half)),
  ]);
  const result = await run('lensblur.jpg', file);
  assert.equal(result.unfilter.state, 'NO_DETERMINISTIC_OUTCOME');
  const finding = result.unfilter.deciding[0] as Finding;
  assert.match(finding.evidence.join('\n'), /\(GImage\): image\/jpeg, about 900 bytes when decoded/);
  assert.match(finding.evidence.join('\n'), /does not define this property/);
  assert.match(finding.evidence.join('\n'), /1 ExtendedXMP segment\(s\) with another GUID ignored/);
  assert.match(finding.evidence.join('\n'), /GDepth:Data present/);
  assert.match(finding.requirement ?? '', /publisher's own definition/);
  assert.equal(finding.output, undefined);

  // a portion missing: the ExtendedXMP is not read at all
  const broken = jpeg(1024, 768, [xmpSegment(standard), extendedSegment(guid, extended.length, 0, extended.subarray(0, half))]);
  const partial = await run('broken.jpg', broken);
  assert.match(evidenceOf(partial.unfilter.deciding), /ExtendedXMP is incomplete or inconsistent/);
  assert.doesNotMatch(evidenceOf(partial.unfilter.deciding), /\(GImage\)/);
});

test('an Exif thumbnail is named with its size; the standard does not say when it was made', async () => {
  const thumb = jpeg(160, 120);
  const tiff = cat(
    text('MM'), be16(42), be32(8),
    be16(1), be16(0x0112), be16(3), be32(1), be16(1), be16(0), be32(26), // IFD0: Orientation; next IFD at 26
    be16(3),
    be16(0x0103), be16(3), be32(1), be16(6), be16(0),
    be16(0x0201), be16(4), be32(1), be32(68),
    be16(0x0202), be16(4), be32(1), be32(thumb.length),
    be32(0),
    thumb,
  );
  const exif = segment(0xe1, cat(text('Exif\0\0'), tiff));
  const file = jpeg(4000, 3000, [exif]);
  const result = await run('camera.jpg', file);
  assert.equal(result.unfilter.state, 'NO_DETERMINISTIC_OUTCOME');
  const e = evidenceOf(result.unfilter.deciding);
  assert.match(e, /primary image: JPEG, 4000 x 3000/);
  // SOI(2) + marker and length(4) + "Exif\0\0"(6) + 68
  assert.match(e, new RegExp(`Exif thumbnail \\(1st IFD\\): JPEG, 160 x 120, ${thumb.length} bytes at offset 80\\.`));
  assert.match(e, /"A small image used to index the primary image"/);
  assert.deepEqual(file.subarray(80, 80 + thumb.length), thumb);
});

test('MP images are listed by the type the MP Index gives them; none of the types is an earlier version', async () => {
  const second = jpeg(1920, 1080);
  const build = (firstSize: number, relative: number) =>
    segment(
      0xe2,
      cat(
        text('MPF\0'), text('II'), le16(42), le32(8),
        le16(3),
        le16(0xb000), le16(7), le32(4), text('0100'),
        le16(0xb001), le16(4), le32(1), le32(2),
        le16(0xb002), le16(7), le32(32), le32(50),
        le32(0),
        le32(0x20030000), le32(firstSize), le32(0), le16(0), le16(0),
        le32(0x00010002), le32(second.length), le32(relative), le16(0), le16(0),
      ),
    );
  const draft = jpeg(4000, 3000, [build(0, 0)]);
  const endian = 2 + 4 + 4; // SOI, marker and length, "MPF\0"
  const file = cat(jpeg(4000, 3000, [build(draft.length, draft.length - endian)]), second);
  const result = await run('camera.jpg', file);
  assert.equal(result.unfilter.state, 'NO_DETERMINISTIC_OUTCOME');
  const e = evidenceOf(result.unfilter.deciding);
  assert.match(e, new RegExp(`MP image 1 of 2: Baseline MP Primary Image, ${draft.length} bytes at offset 0`));
  assert.match(e, new RegExp(`MP image 2 of 2: Large Thumbnail \\(Class 2, Full HD equivalent\\), ${second.length} bytes at offset ${draft.length}`));
  assert.match(e, /None marks an earlier version/);
  assert.doesNotMatch(e, /follow the last byte/);
});

test('a plain JPEG embeds nothing; bytes after its end are counted and not interpreted', async () => {
  const plain = await run('plain.jpg', jpeg(100, 100));
  assert.equal(plain.unfilter.state, 'NO_DETERMINISTIC_OUTCOME');
  assert.equal((plain.unfilter.deciding[0] as Finding).condition, 'The file embeds nothing besides the picture it displays.');
  assert.match((plain.unAi.deciding[0] as Finding).condition, /W2 reads no statement about AI/);

  const trailer = await run('trailer.jpg', cat(jpeg(100, 100), [1, 2, 3, 4, 5]));
  assert.match(evidenceOf(trailer.unfilter.deciding), /5 bytes follow the last byte the record accounts for/);
});

test('the walker is not fooled by marker bytes inside segments or by several scans, and says where a cut file stops', async () => {
  const tricky = cat(
    [0xff, 0xd8],
    segment(0xe0, Uint8Array.from([0xff, 0xd9, 0xff, 0xda, 0xff, 0xd8])),
    segment(0xc2, Uint8Array.from([8, ...be16(30), ...be16(40), 1, 1, 0x11, 0])),
    segment(0xda, Uint8Array.from([1, 1, 0, 0, 0, 0])),
    [0x01, 0xff, 0x00, 0xff, 0xd7, 0x02],
    segment(0xc4, Uint8Array.from([0, 1, 2, 3])),
    segment(0xda, Uint8Array.from([1, 1, 0, 1, 63, 0])),
    [0xff, 0xff, 0x00, 0x03],
    [0xff, 0xd9],
  );
  const whole = await run('progressive.jpg', cat(tricky, [7, 7]));
  const e = evidenceOf(whole.unfilter.deciding);
  assert.match(e, new RegExp(`primary image: JPEG, 40 x 30, ends at offset ${tricky.length} of ${tricky.length + 2} bytes`));
  assert.match(e, /2 bytes follow/);

  const cut = await run('cut.jpg', tricky.subarray(0, tricky.length - 2));
  assert.equal(cut.unfilter.state, 'NO_DETERMINISTIC_OUTCOME');
  assert.match((cut.unfilter.deciding[0] as Finding).condition, /could not follow this JPEG to the end of its primary image/);
});

// ---- other containers: structure only ----

const box = (type: string, ...payload: (Uint8Array | number[])[]) => {
  const body = cat(...payload);
  return cat(be32(body.length + 8), text(type), body);
};
const full = (type: string, version: number, flags: number, ...payload: (Uint8Array | number[])[]) =>
  box(type, [version, (flags >> 16) & 255, (flags >> 8) & 255, flags & 255], ...payload);

function heif(primaryType: string, reference: string): Uint8Array {
  const infe = (id: number, type: string, hidden: boolean) => full('infe', 2, hidden ? 1 : 0, be16(id), be16(0), text(type), [0]);
  return cat(
    box('ftyp', text('heic'), be32(0), text('mif1'), text('heic')),
    full(
      'meta', 0, 0,
      full('hdlr', 0, 0, be32(0), text('pict'), new Uint8Array(12), [0]),
      full('pitm', 0, 0, be16(3)),
      full('iinf', 0, 0, be16(3), infe(1, 'hvc1', true), infe(2, 'hvc1', true), infe(3, primaryType, false)),
      full('iref', 0, 0, box(reference, be16(3), be16(2), be16(1), be16(2)), box('thmb', be16(2), be16(1), be16(1))),
    ),
    box('mdat', [1, 2, 3, 4]),
  );
}

test('a HEIF overlay is reported as composed from stored pictures, and the gap is named as fishifry\'s', async () => {
  const overlay = await run('edited.heic', heif('iovl', 'dimg'));
  for (const verdict of [overlay.unfilter, overlay.unAi]) {
    assert.equal(verdict.state, 'NO_DETERMINISTIC_OUTCOME');
    const finding = verdict.deciding[0] as Finding;
    assert.match(finding.condition, /composed from other pictures stored in it/);
    assert.match(finding.evidence.join('\n'), /HEIF primary item: #3, type 'iovl'/);
    assert.match(finding.evidence.join('\n'), /HEIF items: 3 \(hvc1 x2, iovl x1\); flagged hidden: 2/);
    assert.match(finding.evidence.join('\n'), /derived \('dimg'\) from 2 stored item\(s\)/);
    assert.match(finding.requirement ?? '', /gap in fishifry, not a property of the file/);
    assert.equal(finding.output, undefined);
  }
  const grid = await run('camera.heic', heif('grid', 'dimg'));
  assert.match((grid.unfilter.deciding[0] as Finding).condition, /names no stored picture as an earlier state/);
  assert.match(evidenceOf(grid.unfilter.deciding), /own tiles, not an earlier picture/);
});

test('a DNG is listed by directory and tag number, with no claim made from tags W2 has not read the specification for', async () => {
  const entry = (tag: number, type: number, n: number, value: number[]) => [...le16(tag), ...le16(type), ...le32(n), ...value];
  const ifd0 = cat(
    le16(6),
    entry(254, 4, 1, le32(1)), entry(256, 4, 1, le32(256)), entry(257, 4, 1, le32(171)),
    entry(330, 4, 1, le32(86)), entry(50706, 1, 4, [1, 4, 0, 0]), entry(50828, 7, 1000, le32(200)),
    le32(0),
  );
  const sub = cat(le16(4), entry(254, 4, 1, le32(0)), entry(256, 4, 1, le32(4032)), entry(257, 4, 1, le32(3024)), entry(262, 3, 1, [...le16(32803), 0, 0]), le32(0));
  const file = cat(text('II'), le16(42), le32(8), ifd0, sub, new Uint8Array(1200));
  assert.equal(8 + ifd0.length, 86);
  const result = await run('converted.dng', file);
  assert.equal(result.unfilter.state, 'NO_DETERMINISTIC_OUTCOME');
  const finding = result.unfilter.deciding[0] as Finding;
  const e = finding.evidence.join('\n');
  assert.match(e, /TIFF image directories: 2; DNGVersion \(50706\) present/);
  assert.match(e, /IFD 0: ImageWidth \(256\) 256, ImageLength \(257\) 171, NewSubfileType \(254\) 1/);
  assert.match(e, /IFD 0 SubIFD 0: ImageWidth \(256\) 4032, ImageLength \(257\) 3024, NewSubfileType \(254\) 0, Compression \(259\) absent, PhotometricInterpretation \(262\) 32803/);
  assert.match(e, /tag 50828 present: 1,000 bytes/);
  assert.match(finding.requirement ?? '', /DNG specification/);
});

test('a video has nothing W2 can return: its tracks are listed and no claim is made from them', async () => {
  const tkhd = new Uint8Array(84);
  tkhd[35] = 1; // alternate_group = 1 (version 0)
  const elst = full('elst', 0, 0, be32(1), be32(1000), be32(500), be16(1), be16(0));
  const trak = (handler: string, ...extra: Uint8Array[]) =>
    box('trak', box('tkhd', tkhd), ...extra, box('mdia', full('hdlr', 0, 0, be32(0), text(handler), new Uint8Array(12), [0])));
  const file = cat(
    box('ftyp', text('isom'), be32(0), text('isom'), text('mp41')),
    box('moov', trak('vide', box('edts', elst)), trak('soun')),
    box('mdat', [0, 0, 0, 0]),
  );
  const result = await run('clip.mp4', file);
  assert.equal(result.container?.kind, 'video');
  for (const verdict of [result.unfilter, result.unAi]) {
    assert.equal(verdict.state, 'NO_DETERMINISTIC_OUTCOME');
    const e = evidenceOf(verdict.deciding);
    assert.match(e, /movie tracks: 2 \(soun x1, vide x1\)/);
    assert.match(e, /track 1 \(video\): alternate group 1, edit list entries 1/);
    assert.match(e, /W2 makes no claim from edit lists or alternate groups/);
    assert.match((verdict.deciding[0] as Finding).requirement ?? '', /The video as it was before the filter or AI step/);
  }
});

test('a container W2 has no reader for says so, as a limit of fishifry', async () => {
  const png = cat([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], be32(13), text('IHDR'), new Uint8Array(17));
  const result = await run('shot.png', png);
  assert.equal(result.unfilter.state, 'NO_DETERMINISTIC_OUTCOME');
  assert.match((result.unfilter.deciding[0] as Finding).condition, /W2 has no reader for this container \(png\)/);
  assert.match((result.unfilter.deciding[0] as Finding).requirement ?? '', /limit of fishifry/);
});

// ---- the contract ----

test('every W2 finding keeps the contract, and the same bytes give the same findings', async () => {
  const withOriginal = cat(jpeg(640, 480, [xmpSegment(dynamicDepthXmp(DEPTH.length, ORIGINAL.length, 'Original'))]), DEPTH, ORIGINAL);
  const inputs: [string, Uint8Array][] = [
    ['a.jpg', withOriginal],
    ['b.jpg', jpeg(10, 10)],
    ['c.heic', heif('iovl', 'dimg')],
    ['d.jpg', Uint8Array.from([0xff, 0xd8, 0xff])],
  ];
  const plain = (findings: Finding[]) =>
    JSON.stringify(findings, (_, v) => (v instanceof Uint8Array ? Array.from(v) : v));
  for (const [name, bytes] of inputs) {
    const first = await way.probe(fromBytes(name, bytes));
    const second = await way.probe(fromBytes(name, bytes));
    assert.equal(plain(first), plain(second));
    assert.deepEqual([...new Set(first.map((f) => f.operation))].sort(), ['un-ai', 'unfilter']);
    for (const f of first) {
      assert.equal(f.way, 'W2');
      assert.ok(f.condition.length > 0);
      assert.equal(f.output !== undefined, f.state === 'DETERMINISTIC_COMPLIANCE');
      if (f.state !== 'DETERMINISTIC_COMPLIANCE') assert.ok(f.requirement);
      if (f.operation === 'un-ai') assert.notEqual(f.state, 'DETERMINISTIC_COMPLIANCE');
    }
  }
  // the returned bytes are a copy: changing them does not change the input
  const [finding] = await way.probe(fromBytes('a.jpg', withOriginal));
  const before = withOriginal.slice();
  (finding as Finding).output?.bytes.fill(0);
  assert.deepEqual(withOriginal, before);
});

test('the XML reader resolves prefixes by namespace and survives comments, CDATA and unclosed input', () => {
  const root = parseXml('<?xml version="1.0"?><!-- c --><a xmlns="urn:d" xmlns:p="urn:p/"><p:b p:k="1 &lt; 2" q=\'x\'/><c><![CDATA[<raw>]]></c><d>');
  const a = root.children[0];
  assert.equal(a?.ns, 'urn:d');
  assert.deepEqual(a?.children.map((n) => `${n.ns}|${n.local}`), ['urn:p|b', 'urn:d|c', 'urn:d|d']);
  assert.deepEqual(a?.children[0]?.attrs, [{ ns: 'urn:p', local: 'k', value: '1 < 2' }, { ns: '', local: 'q', value: 'x' }]);
  assert.equal(a?.children[1]?.text, '<raw>');
  assert.deepEqual(readXmp('not xml at all'), { directories: [], images: [], hasGDepth: false });
});
