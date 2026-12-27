# W2 facts: embedded original (researched with the format owners, 2026-12-26)

Proof standard applied (F-0005): COMPLIANCE only where the file's own record states that an embedded item is the original or an earlier state. Where a format merely permits it, the item is named as evidence under NO_DETERMINISTIC_OUTCOME.

## Read from the agency, with its words

### Dynamic Depth 1.0 (Google; https://developer.android.com/static/media/camera/camera2/Dynamic-depth-v1.0.pdf) : the one statement of "original"
- Image:ItemSemantic value Original: "Indicates that the media item is an original version of the primary image, such as an unfiltered color image that may be used to render a depth effect." Value Primary: "Indicates that the item is the primary display ready image in the container. The container may have only one Primary item."
- Profile Depth Photo: "In depth photography, the primary image is the presentation or display-ready copy of the image." Informative: "a backup of the original image is stored along with the matching depth data in the Camera 0 Image, and the primary image is treated as a 'presentation' or 'display' copy."
- Container: "The concatenated file container consists of a composite file where the primary image file has zero or more secondary media files appended to it." "Media items must be located in the container file in the same order as the media item elements in the directory and must be tightly packed." "The directory may contain only one primary image item and it must be the first item in the directory."
- Location rule: "The location of media item resources in the container is determined by summing the Length's of the preceding secondary item resources to the length of the primary image encoding plus Padding if specified." "The length of the primary item may be determined by parsing the primary image based on its MIME type starting at the beginning of the file container." "Length 0 in secondary media items indicates that the media item resource is shared with the previous media item."
- Link: "Media items in the container directory are referred to by ItemURI attributes from Image or Depth Map elements in the metadata." Item:DataURI is "Required if there is an element that references this Container, such as Image, Depth Map, or AppInfo."
- Namespaces as printed: http://ns.google.com/photos/dd/1.0/container, .../dd/1.0/image, .../dd/1.0/device, .../dd/1.0/camera. The Item namespace URI did not survive text extraction; W2 therefore finds a directory entry's properties by their names under the rdf:li, in any namespace.
- An ISO-BMFF primary (HEIC) may hold the same items "as other boxes in the container". Not implemented: W2 reads the concatenated (JPEG) form only.

### Motion Photo format 1.0 (Google; https://developer.android.com/media/platform/motion-photo-format)
- Container namespace http://ns.google.com/photos/1.0/container/ ; Item namespace http://ns.google.com/photos/1.0/container/item/ .
- Item:Semantic values: Primary ("the primary display ready image in the container") and MotionPhoto ("the video container"). "motion photos with a primary Ultra HDR image must also include a media item with an item semantic of \"GainMap\"". No value for an earlier state.
- Same location rule; "Length is expected to be 0 in a primary media item"; only the first item may have Padding.
- "Since XMP is carried over by most well behaved editors, still image files may still have a residual value of 1 for this field even though the appended video has been stripped." So a record can outlive the bytes it describes: W2 checks the located bytes before it returns them.

### Google depth-map metadata (https://developers.google.com/depthmap-metadata/reference, /encoding, /examples)
- Defines GDepth only (namespace http://ns.google.com/photos/1.0/depthmap/; "GDepth:Data: The base64 encoded depth image"). The pages do not define a GImage property or say where an original image is kept. So a `Data` property in http://ns.google.com/photos/1.0/image/ is evidence, not proof.

### XMP Specification Part 3, Storage in Files (Adobe; https://github.com/adobe/XMP-Toolkit-SDK/blob/main/docs/XMPSpecificationPart3.pdf)
- StandardXMP is an APP1 segment with the signature "http://ns.adobe.com/xap/1.0/\0".
- ExtendedXMP segment: "A null-terminated signature string of \"http://ns.adobe.com/xmp/extension/\"."; "A 128-bit GUID stored as a 32-byte ASCII hex string"; "The full length of the ExtendedXMP serialization as a 32-bit unsigned integer"; "The offset of this portion as a 32-bit unsigned integer."; then the portion.
- "A reader must incorporate only ExtendedXMP blocks whose GUID matches the value of xmpNote:HasExtendedXMP." Namespace "http://ns.adobe.com/xmp/note/".

### Exif 2.32 (CIPA DC-008-Translation-2019; https://www.cipa.jp/std/documents/e/DC-X008-Translation-2019-E.pdf)
- "Thumbnail: A small image used to index the primary image". "The 1st IFD may be used to record a thumbnail image." JPEGInterchangeFormat (0x0201): "The offset to the start byte (SOI) of JPEG compressed thumbnail data."; JPEGInterchangeFormatLength (0x0202): "The number of bytes of JPEG compressed thumbnail data."
- Nothing says the thumbnail is, or stays, an earlier state of the primary image.

### Multi-Picture Format (CIPA DC-007-Translation-2009; the cipa.jp URL now answers 404, read from the Internet Archive copy https://web.archive.org/web/20190713230858/http://www.cipa.jp/std/documents/e/DC-007_E.pdf)
- MP Entry is 16 bytes: Individual Image Attribute (4), Size (4), Data Offset (4), Dependent image 1 and 2 Entry Number (2 + 2).
- Data Offset: "This offset is specified relative to the address of the MP Endian field in the MP Header, unless the image is a First Individual Image, in which case the value of the offset shall be NULL".
- MP Type codes (Table 4): Baseline MP Primary Image 030000; Large Thumbnail Class 1 (VGA equivalent) 010001, Class 2 (Full HD equivalent) 010002; Multi-Frame Image Panorama 020001, Disparity 020002, Multi-Angle 020003; Undefined 000000. "MP Format only supports the MP Type Codes listed in Table 4." No type for an earlier version.

### HEIF (Nokia Technologies' description of the format; https://nokiatech.github.io/heif/technical.html)
- Derived images allow non-destructive editing: "specifying a transformation operation that is applied to one or more input images." Types: 'iden', 'grid' ("a grid of input images of the same width and height"), 'iovl' (overlays input images "in indicated order and locations onto the canvas of the output image").
- Pre-derived coded image: "A coded image that has been derived from other images." Hidden image: "An image that should never be displayed." Thumbnail: "A smaller-resolution representation of a master image." Auxiliary image: "An image that complements a master image".
- So the inputs of an overlay precede it by construction. Not read: ISO/IEC 23008-12 itself. The sentence that fixes layer order (bottom-most first) was found only second-hand, in a patent that quotes the standard.

## Not readable today
- DNG specification (Adobe): https://helpx.adobe.com/content/dam/help/en/photoshop/pdf/DNG_Spec_1_7_1_0.pdf answered 403 Forbidden (guard ledger R014, closed; not retried or routed around). The ISO edition (ISO 12234-4) is sold; only its table of contents was seen second-hand ("Enhanced image data", "OriginalRawFileData"). W2 makes no claim from DNG tags.
- ISO/IEC 14496-12 (ISO base media file format) and Apple's QuickTime File Format pages (the page returned no content). W2 makes no claim from edit lists, alternate groups or tracks.

## Decision per candidate
| candidate | record states an earlier state? | W2 returns |
|---|---|---|
| JPEG + Dynamic Depth, Image:ItemSemantic "Original", item located and whole | yes, in the specification's words | unfilter: COMPLIANCE with the item's bytes; un-AI: NO_DETERMINISTIC_OUTCOME (no statement about AI) |
| same, but the item is not where the directory says, a Length is missing, or the URI matches no item | the record no longer describes the file | NO_DETERMINISTIC_OUTCOME, the mismatch named |
| Dynamic Depth item with any other semantic or name (e.g. DataURI "android/original_image" under semantic Primary) | no: a name is not a defined semantic | NO_DETERMINISTIC_OUTCOME, item named |
| Motion Photo / Ultra HDR items (Primary, MotionPhoto, GainMap) | no | NO_DETERMINISTIC_OUTCOME, items named with position |
| GImage:Data (base64 picture in ExtendedXMP) | not defined on the publisher's pages | NO_DETERMINISTIC_OUTCOME, named with MIME and size |
| Exif thumbnail (1st IFD) | no | NO_DETERMINISTIC_OUTCOME, named with size and position |
| MP images (large thumbnails, multi-frame) | no | NO_DETERMINISTIC_OUTCOME, listed by type |
| bytes after the last accounted byte (vendor trailers) | no published format read | NO_DETERMINISTIC_OUTCOME, counted |
| HEIF/AVIF overlay ('iovl') or 'base' references from the primary item | yes by construction, but W2 does not return one | NO_DETERMINISTIC_OUTCOME; the requirement names fishifry's gap |
| HEIF/AVIF otherwise (grid tiles, thumbnails, auxiliary images) | no | NO_DETERMINISTIC_OUTCOME, structure listed |
| TIFF/DNG (preview and raw directories, tag 50828) | specification unread | NO_DETERMINISTIC_OUTCOME, directories listed by tag number |
| MP4/MOV video (tracks, edit lists, alternate groups) | nothing found; specification unread | NO_DETERMINISTIC_OUTCOME, tracks listed |
| PNG, GIF, WebP, WebM/Matroska | not researched; no reader | NO_DETERMINISTIC_OUTCOME, said to be a limit of fishifry |

## What would promote a candidate
- GImage: Google's own definition of the property (an archived copy of its 2014 depth-map page, or Google's answer).
- HEIF overlay: the text of ISO/IEC 23008-12 for layer order and for `base`; then the output (the same file with the primary item re-pointed, or a re-wrapped item) checked against a real HEIF decoder.
- DNG: the DNG specification's text for NewSubFileType values, enhanced image data and OriginalRawFileData; a zlib inflate is available on every target as DecompressionStream, so no dependency is needed.
- Dynamic Depth in HEIC: the box-URI form of the container.

## Not verified
- No file from a real camera was available. The COMPLIANCE path is proven on vectors built to the specification's words; whether a given phone writes ItemSemantic "Original" is still to be seen on a device.
- Output bytes are copied, not decoded: W2 checks that the item begins and ends as a whole picture of its stated type (JPEG: SOI and EOI), not that it decodes.

## Integration needs
- Register: `export { way as W2 } from './W2/index.ts';` in app/src/ways/registry.ts. No new dependency; no native code; no UI change beyond showing an output whose MIME may be image/jpeg, image/png, image/heic or image/avif.
- W2 imports `detect` and `HEAD_LENGTH` from core/signature.ts (used only when a caller probes without the gate).
- Duplicated readers to reconcile: JPEG segment walk, XMP packet and ExtendedXMP assembly, ISO-BMFF box walk, TIFF IFD walk (W2/jpeg.ts, xmp.ts, isobmff.ts, tiff.ts). W5 will need the same XMP and box readers.
- Left to W5: xmpMM history (DerivedFrom, History, OriginalDocumentID), C2PA, IPTC. W2 reads none of them.
- Type-checked with the working copy's TypeScript 7.1.2 against the home's tsconfig (strict, erasableSyntaxOnly): clean.
