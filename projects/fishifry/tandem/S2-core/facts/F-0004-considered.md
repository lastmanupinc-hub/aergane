# F-0004 the considered record knows W7 to W10 (S2-core step 4, 2026-12-27; the Sprite, Node 24.22.1, Chromium 161.0.8219.4 headless)

Where a file of the home says the record lists "W1 to W7" or "Every way considered (7)" (F-0009 of the project), read ten ways and this fact.

## Done in this step (trajectory item 6)
- `app/src/core/considered.ts`: the catalogue is the ten ways of the partition. W7 is no longer closed: its entry has no `closed` block. Only W3 is closed for every file; W4 stays closed for video.
  - Names (the label of a finding, `wayLabel`): W7 "blind reversal", W8 "learned reversal", W9 "earlier copy elsewhere", W10 "generator's mark". Titles follow memory/doors/PARTITION.md.
  - New `Entry.absent`: for a way with no module in the build, said after "This build of fishifry has no module for this way, so it was not asked." W7 and W8: works from the file alone, needs no original and no record; what it returns is an estimate, shown as "Reversed (estimate)", never called the original (W7's proofs are why). W9: needs a search service asked with the photo, so the photo would leave the device; none is connected; that service's terms decide. W10: a mark found proves generation; no mark found proves nothing.
  - `silent` for W7, W8, W10 (the ways that measure pixels): for a video, "this build decodes pictures only: no frame of a video is handed to a way"; for a picture, the plain sentence. A way that answers for itself (NO_DETERMINISTIC_OUTCOME with its own condition) stands `answered`, and this text is not used.
  - No new standing, no change in the gate, the screen or the style sheet. The rule of F-0009 holds: registering a way moves it to `answered` or `nothing-for-this-file` with no change in this file. So the registry line is all W7 to W10 need here.
  - The header comment now names F-0010 (part of item 7 for this file).
- `app/test/considered.test.ts`: PARTITION is W1 to W10; two new tests (W7 to W10 stand by the registry alone, never closed, with a real reversal finding built by `reversalOutput`; the silent-for-video reason); the unknown ways of the last test are now W11 and W12. 9 tests.
- `app/test/integration.test.ts`: every answer's record holds W1 to W10.
- `app/test/e2e/run.mjs`: PARTITION is W1 to W10; only W3 is expected closed for every file; W7 to W10 must stand `not-in-this-build`, `answered` or `nothing-for-this-file` (`not-asked` for a file that is no picture or video), and a way not in the build must say what it would do. It passes with or without their registry lines.

## Executed (after the step)
- `tsc --noEmit`: no error outside `src/ways/W8` (the neighbour's `face.ts` has errors of its own while it is written).
- `node --test` without `test/W7.*` and `test/W8.*`: 241 tests, 241 pass. With them (`npm test`): 271, 267 pass; the 4 failing are the neighbour's `test/W8.math.test.ts`, in progress.
- `npm run build`: dist/app.js 378.1 kb (no W7 to W10 in it: none is registered).
- `node test/e2e/run.mjs --playwright ~/toolchains/playwright`: 754 checks at 2 viewports, 0 failed (672 before; the list now has ten ways). `screen.mjs`: 111, 0 failed. `pixels.mjs`: 30, 0 failed.

## Found for the next steps
- W8's fact (`tandem/W8/facts/F-0002-runtime.md`, line 21) asks two changes of the page's content policy in `app/web/index.html`, which is S2-core's: `'wasm-unsafe-eval'` in `script-src` (to compile WebAssembly) and `connect-src 'self'` (to fetch the `.wasm` and the model from the app's own files). Nothing leaves the device by either. To be made when W8 is registered, with the e2e runs' policy checks following (`run.mjs` holds that only the page's own origin is asked).
- As of this step: `src/ways/W7/` exists (untracked, being written); `src/ways/W8/` has `index.ts`; neither exports a way that passes its own tests yet, so no registry line was written.
