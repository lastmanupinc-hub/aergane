# W2 log (tandem for way W2, 2026-12-26)

1. Researched each candidate with the format owner (facts.md). Readable: Dynamic Depth 1.0, Motion Photo format 1.0, Google's depth-map pages, XMP Part 3, Exif 2.32, MPF (archive copy), Nokia's HEIF description. Refused or unreadable: Adobe's DNG specification (403, ledger R014, closed with `next`), ISO/IEC 14496-12 and 23008-12 (sold), Apple's QuickTime page (no content).
2. One candidate carries a statement of "original" in the agency's words: Dynamic Depth's Image:ItemSemantic "Original". Built that as COMPLIANCE. Every other candidate is evidence under NO_DETERMINISTIC_OUTCOME.
3. Wrote app/src/ways/W2/: index.ts (the way), bytes.ts, jpeg.ts (segment walk to EOI, Exif thumbnail, MP Index), xmp.ts (namespace-aware XML reader, StandardXMP and ExtendedXMP, directories and image semantics), isobmff.ts (HEIF items, movie tracks), tiff.ts (image directories). 1,235 lines, no dependency.
4. Wrote app/test/W2.embedded.test.ts: 16 tests on vectors built from bytes in the test.
5. Executed with Node 24.24.0: `node --test "test/W2.*.test.ts"` 16 pass, 0 fail. Whole suite `test/*.test.ts` at that moment: 136 pass, 0 fail. Type check of the W2 files against the home tsconfig: clean.

Outcome per door:
- P3 (unfilter pictures): success, one proven path (JPEG with a Dynamic Depth "Original" item).
- P4 (unfilter videos): termination. Nothing in a video container was found that states an earlier version; the container specifications were not readable.
- P5 (un-AI pictures): termination for this way. No embedded-data format read says anything about AI; W2 never answers COMPLIANCE for un-AI. When an AI step was among what was applied to a returned original, the unfilter output is also the pre-AI picture, and W2 says so in the requirement.
- P6 (un-AI videos): termination, as P4.
