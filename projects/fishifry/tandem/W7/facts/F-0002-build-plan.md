# F-0002 what W7 builds, in order, and its rules (plan from F-0001, 2026-12-27; drop each line when it is built)

Nothing is built yet: `app/src/ways/W7/` does not exist. The earlier proofs (`app/test/W7.identifiability`, `W7.non-injective`, `W7.un-ai`: 22 tests) pass and stay.

## Build steps, one a step
1. `raster.ts` (opaque check, channel planes, histograms), `guard.ts` (below), `tone.ts` (kind 1: gain and offset about a pivot, gamma, levels; per channel), `index.ts` (the `way`, id `W7`), tests `app/test/W7.tone.test.ts`, `W7.way.test.ts`.
2. `upscale.ts` (kind 9: nearest, linear, cubic a = -0.5 and -0.75, pixel centres at half positions; factors 2, 3, 4, 3/2 and whatever period Gallagher's second-derivative signal gives), `W7.upscale.test.ts`.
3. `sharpen.ts` (kind 8: overshoot measure at step edges; amount and radius from a fixed grid; inverse by a fixed number of conjugate-gradient rounds on (1 + a)I - aG), `W7.sharpen.test.ts`.
4. `matrix.ts` (kind 2: saturation about the luma axis), `blocks.ts` (kind 10: energy of the 8x8 grid in the pixel differences, named in the answer), tests.
5. Last fact for S2-core (registry line, what the screen shows) and the termination record for kinds 3 to 7, 11 to 13 and video.

## Rules of the code (each comes from F-0010's four requirements)
- Found = thin range (F-0001): every opaque sample lies in the range of the named edit; the `measure` states the range's share d, the number of samples N, and what was counted (for a tone curve: which levels the curve cannot produce and that all are empty). Kind 8 is the one prior-based finding and its `measure` says so, with "the bytes do not say whether the camera or an app sharpened".
- Nothing when nothing is found: a raster with any alpha below 255, with fewer than a fixed number of samples, or with too few distinct levels (a drawing, a screenshot of text) gets no finding of kinds 1, 2. An unedited raster gives NO_DETERMINISTIC_OUTCOME, never an output.
- Same bytes everywhere: only `+ - * /`, `Math.sqrt`, `Math.round`, `Math.floor`, `Math.abs`, `Math.min`, `Math.max` and typed arrays. Not `Math.pow`, `exp`, `log`, `sin`, `cos`: ECMAScript leaves their last digits to the engine. Powers and Gaussians come from the way's own fixed series. Fixed loop counts, no clock, no random draw. Thresholds are named constants with their reason beside them.
- Several edits: the one applied last is reversed first; then W7 looks again, up to a fixed number of rounds. Each reversed edit is one entry of `edits`.
- The output is made by `reversalOutput(raster, method, edits)` of `app/src/core/reversal.ts` (S2-core's; present 2026-12-27 11:20 UTC), method `{ name: 'W7 fixed mathematics', version: '1' }`, no weights. The gate checks the file's statement with `reversalFault`.
- Findings: `unfilter` is DETERMINISTIC_COMPLIANCE with basis `reversal`, `edits`, `method`, `output`, or NO_DETERMINISTIC_OUTCOME whose condition names every kind looked for, with signs in `edits` (kind 10, a weak kind 8) and a requirement naming who holds what would settle it. `un-ai` is NO_DETERMINISTIC_OUTCOME always. No `input.pixels` (Node, a video, a refusal by the platform): NO_DETERMINISTIC_OUTCOME naming what is missing.

## The guard (a hazard found in `app/src/platform/pixels.ts`, S2-core's)
The platform decodes with `colorSpaceConversion: 'default'` into an sRGB canvas: the raster is "the picture as the person sees it", not the stored samples. For a file that carries a colour profile other than sRGB (a Display P3 photo), or a PNG with a `gAMA` chunk, the engine itself applies a matrix and a curve at 8 bits. That conversion has a thin range of its own, so W7 would name the decoder's conversion as the sender's edit. `guard.ts` therefore reads the file through `input.read`: PNG chunks `iCCP`, `cICP`, `gAMA`, `cHRM`, `sRGB`; JPEG `APP2 ICC_PROFILE`; and the container's format. Kinds 1, 2 and 9 are looked for only when the stored samples reach the raster unchanged (lossless format, sRGB or no colour signalling, 8 bits a sample). Otherwise the condition says which signalling stopped it. A lossy container (JPEG, lossy WebP, HEIF, AVIF) leaves kinds 8 and 10 only.

## Tests (rasters built in the test by fixed integer arithmetic, no file, no decoder)
- For each kind: apply the known edit, reverse, and state how close: share of samples equal to the earlier raster, largest difference, PSNR against the earlier raster compared with the edited one.
- An unedited raster of each fixture gives no reversal. The same raster twice gives the same bytes, and the bytes' SHA-256 is pinned in the test.
- The edit followed by an 8x8 DCT quantisation written in the test (the messenger): kinds 1, 2, 9 are not found, kind 10 is named.
- The way through a fake `MediaInput` with `pixels`: findings as the contract, `reversalFault` undefined.
- Run: `cd projects/fishifry/app && node --test test/W7.*.test.ts && npm run typecheck`.
