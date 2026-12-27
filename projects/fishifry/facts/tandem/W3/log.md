# W3 log (tandem for way W3, 2026-12-26)

1. Researched each candidate with the owner of its format (list and quotes in facts.md): Adobe XMP Camera Raw and ResourceEvent, Adobe Photoshop File Formats, Apple PHAdjustmentData, Apple Photographic Styles (user guide), Apple QuickTime File Format, ICC.1:2022, W3C PNG, Google Ultra HDR, libjpeg-turbo jpegtran, Exif 2.32, TIFF 6.0, Nokia HEIF, AV1 film grain, C2PA 2.2.
   Not reached: Adobe DNG specification (403), ISO/IEC 23008-12 and ISO 21496-1 (sold by ISO), the film grain sections of the AV1 specification page (served cut short), any Apple developer page on Photographic Styles (none found).
2. Asked the three questions of every candidate (table in facts.md). None passes all three.
3. Wrote and ran `projects/fishifry/app/test/W3.termination.test.ts`: 6 tests, 6 pass. They execute the arithmetic behind the third question (8-bit rounding and clipping merge samples; a one-to-one map on lossless samples inverts exactly; after lossy coding it does not).
4. Ran the whole suite once (`test/*.test.ts`): 105 tests, 105 pass, the other tandems' tests present at that moment included. Types were not checked here (no `tsc` run on this host); the file is written for the project's strict settings.
5. Outcome: W3 terminated, NO_DETERMINISTIC_OUTCOME for the way on P3, P4, P5, P6. The boundary text is in facts.md. No module in `src/ways/W3/`; nothing to register.

No refusal was met. No account, key, spending, message, install or build was involved.
