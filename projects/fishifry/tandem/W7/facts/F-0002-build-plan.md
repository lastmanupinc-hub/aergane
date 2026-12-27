# F-0002 what W7 builds, in order, and its rules (plan from F-0001, 2026-12-27; drop each line when it is built)

Built: step 1 (kind 1, tone; see F-0003). `app/src/ways/W7/` holds `raster.ts`, `guard.ts`, `tone.ts`, `index.ts` (exports `way`, id `W7`, `METHOD`, `MAX_ROUNDS`, `LOOKED_FOR`, `NOT_IN_THE_SAMPLES`). Tests: `app/test/W7.tone.test.ts` (19), `W7.way.test.ts` (9), shared fixtures in `app/test/W7.kit.ts`; the 22 earlier proofs (`W7.identifiability`, `W7.non-injective`, `W7.un-ai`) pass and stay. 50 tests pass, `npm run typecheck` passes (2026-12-27).

## Build steps left, one a step
2. `upscale.ts` (kind 9: nearest, linear, cubic a = -0.5 and -0.75, pixel centres at half positions; factors 2, 3, 4, 3/2 and whatever period Gallagher's second-derivative signal gives), `W7.upscale.test.ts`. In `index.ts` it joins the round loop of `unfilter` beside `findTone` (the edit applied last is found first), and `LOOKED_FOR` gains its words.
3. `sharpen.ts` (kind 8: overshoot measure at step edges; amount and radius from a fixed grid; inverse by a fixed number of conjugate-gradient rounds on (1 + a)I - aG), `W7.sharpen.test.ts`. Kind 8 is the first kind looked for in a lossy file: `index.ts` now returns before looking when `guard.exact` is false, so that branch changes here, and `guard.ts` then reads JPEG `APP2 ICC_PROFILE` (not read yet: a JPEG stops as lossy before it matters).
4. `matrix.ts` (kind 2: saturation about the luma axis), `blocks.ts` (kind 10: energy of the 8x8 grid in the pixel differences, named in the answer as a sign in `edits` of a NO_DETERMINISTIC_OUTCOME), tests.
5. Last fact for S2-core and the termination record for kinds 3 to 7, 11 to 13 and video. The registry line is `export { way as W7 } from './W7/index.ts';` (not in `app/src/ways/registry.ts` on 2026-12-27; W7 does not edit it). The screen shows a W7 success as a reversal: "Reversed (estimate)", each `edits[].kind` and `where`, `method`, and the `measure` on request; the measure carries the limits (offset read, not measured; a drawn picture shows the same levels).

## Rules of the code (each comes from F-0010's four requirements)
- Found = thin range (F-0001): every opaque sample lies in the range of the named edit; the `measure` states what was counted. Kind 8 is the one prior-based finding and its `measure` says so, with "the bytes do not say whether the camera or an app sharpened".
- Nothing when nothing is found: an unedited raster gives NO_DETERMINISTIC_OUTCOME, never an output.
- Same bytes everywhere: only `+ - * /`, `Math.sqrt`, `Math.round`, `Math.floor`, `Math.abs`, `Math.min`, `Math.max` and typed arrays. Not `Math.pow`, `exp`, `log`, `sin`, `cos`. `tone.ts` exports `ln`, `exp`, `power` by fixed series (within 1e-12 of the engine; a Gaussian for step 3 comes from `exp`). Fixed loop counts, no clock, no random draw. Thresholds are named constants with their reason beside them. Number text by `toFixed`.
- Several edits: the one applied last is reversed first; then W7 looks again, `MAX_ROUNDS` = 4. Each reversed edit is one entry of `edits`.
- The output is `reversalOutput(raster, METHOD, edits)` of `app/src/core/reversal.ts`; the gate checks it with `reversalFault`.
- `un-ai` is NO_DETERMINISTIC_OUTCOME always. A video: both findings NO_DETERMINISTIC_OUTCOME naming the missing frame source and fixed video encoder.

## The guard (`guard.ts`, built)
The platform decodes with `colorSpaceConversion: 'default'` into an sRGB canvas, so a file with colour signalling reaches W7 converted, and the conversion has a thin range of its own. `readGuard(input)` reads chunk headers through `input.read` and gives `{ exact, lossy, why }`. Exact: PNG of 8 bits, colour type 0, 2, 4 or 6, without `acTL`, `cICP`, `iCCP`, and `gAMA` or `cHRM` only beside `sRGB`; WebP `VP8L` without animation or ICC flag. Lossy: JPEG, HEIF, AVIF, WebP `VP8 `. Others (GIF, palette PNG, 16-bit PNG, TIFF, DNG) are not read. Kinds 1, 2 and 9 are looked for only when `exact`.

## Tests (rasters built in the test by fixed integer arithmetic, no file, no decoder)
- `W7.kit.ts`: `photo(width, height, seed, darkest, range)`, `edit(raster, map)`, `closeness(a, b, keep)` (share equal, largest difference, PSNR), `messenger(raster)` (8x8 DCT rounding), `withChunk(png, type, body)`, `decodePng(bytes)`, `sha256`, `sequence(seed)`.
- For each kind: apply the known edit, reverse, state how close. An unedited raster gives no reversal. The same file twice gives the same bytes; pinned are the SHA-256 of what W7 itself computes (reversed pixels, the edits' words), not the file around them, which is the core's.
- The edit followed by `messenger`: kinds 1, 2, 9 are not found; kind 10 will be named.
- Run: `cd projects/fishifry/app && node --test test/W7.*.test.ts && npm run typecheck`.
