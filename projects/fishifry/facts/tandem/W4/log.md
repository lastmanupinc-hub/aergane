# W4 log (tandem for way W4, 2026-12-26)

1. Researched Android (Camera2, ImageFormat, DngCreator, AOSP's DNG writer), Apple (RAW and ProRAW capture, WWDC21 10160, Final Cut Camera guide) and Capacitor 9 plugin pages: facts.md. The DNG specification itself was refused (HTTP 403; ledger R013, closed with a next step).
2. Wrote the way in `app/src/ways/W4/`: `tiff.ts` (directory reader), `dng.ts` (what the file's own tags say; which files the pipeline reads), `develop.ts` (pipeline 1), `color.ts` (matrices, exact sRGB table), `png.ts` (stored-deflate PNG), `capture.ts` (bridge to the device camera, the capture record, what there is for video), `index.ts` (the way).
3. Wrote `app/test/W4.dng.test.ts`: 15 tests on DNGs built from bytes in the test. Executed with Node 24.24.0: 15 pass. Whole suite (`test/*.test.ts`): see the last line of this log. Type check of the whole project with the checker from the working copy outside the home: no error in W4 files.
4. Wrote native capture sources, unbuilt: `app/native/W4/android/W4CapturePlugin.java` (Camera2, RAW_SENSOR, DngCreator) and `app/native/W4/ios/W4CapturePlugin.swift` (AVFoundation Bayer RAW). Not wired into the shells. Unproven until a build host exists (B-0004).

## Outcome per door
- P3 unfilter pictures: SUCCESS for a DNG whose main image is an uncompressed colour filter mosaic (what Android writes): DETERMINISTIC_COMPLIANCE with the developed PNG. Refused with the reason: LinearRaw DNGs, compressed mosaics, patterns other than 2 by 2, ActiveArea starting on an odd row or column.
- P5 un-AI pictures: NO_DETERMINISTIC_OUTCOME for a picked DNG (the file cannot state what happened before it was written). DETERMINISTIC_COMPLIANCE only for a picture fishifry itself captures through the platform's sensor path; that path's native code is written and unbuilt on both platforms.
- P4, P6 videos: NO_DETERMINISTIC_OUTCOME on both platforms (`videoFindings`). Android documents no sensor video; Apple's ProRes RAW needs an iPhone 17 Pro or later with an external drive and is Apple's own codec.

Whole suite at the end (`test/*.test.ts`, other tandems' tests present at that moment included): 136 tests, 136 pass, 0 fail.
