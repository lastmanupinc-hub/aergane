# F-0005 the texts say the corrected goal (S2-core step 5, 2026-12-27; the Sprite, Node 24.22.1, Chromium 161.0.8219.4 headless)

This file is S2-core's fifth fact. It is not the project's old F-0005 (the superseded meaning, replaced by F-0010).

## Done in this step (trajectory item 7)
- `app/web/index.html`, the header line: "Unfilters and un-AI's pictures and videos somebody sent you. It returns the earlier file where one is in reach. Where none is, it reverses the edits it can find and shows the result as an estimate, never as the original." The footer ("Everything happens on this device. Nothing is uploaded.") stays: it is true of this build (H1), and stays true with item 7b (the model is fetched from the app's own files).
- `app/src/core/gate.ts`, `UNSETTLED` (the gate's own NO_DETERMINISTIC_OUTCOME, used only when no way had a finding for the operation):
  - condition: "No way of this build found proof of what this file was before a filter, or a filter in it that it can reverse. That is not proof that no filter was applied." (un-AI: "an AI step", "That is not proof that no AI was used.")
  - requirement: "Either one." the file as it was before (the original, or a copy whose record states its history; who holds it), "Or a method that finds the filter in this file and reverses it, as an estimate: a build of fishifry that has one for this kind of file."
  - So neither superseded limit is stated: the original is one thing that settles it, not the only one, and finding nothing is never worded as proof of no edit (F-0010, rule 1).
- `app/test/gate.test.ts`: the test of the gate's own answer asks for "Either one.", "reverses it, as an estimate", the "not proof" sentence, and no "only when", "must exist", "never uses".
- Comments: `test/gate.test.ts`, `test/integration.test.ts` and `src/ways/W5/index.ts` (two places) name F-0010. `src/ui/flow.ts` named F-0005 no longer. `src/core/types.ts` line 1 keeps "F-0010, which replaces F-0005": that is true.
- `app/package.json` description: "fishifry: unfilters and un-AI's pictures and videos somebody sent you, to catch catfish. Each file is answered with one of four states; without the original, a reversal is shown as an estimate."
- Read and left as they are, because they state what one way needs, not a limit of fishifry: the conditions and requirements of W1, W2, W4, W5, W6 (W4's "no trained model" is about its own pipeline); the screen's sentences in `src/ui` (written in step 3 under F-0010). Not touched: `demo/site/index.html`, `README.md`.

## Open in the header line
- No way W7 to W10 is registered at this step, so in this build "the edits it can find" are none, and the considered record says so for each ("This build of fishifry has no module for this way"). The line becomes whole when W7 or W8 is registered. If neither is registered by the final run, the header's third sentence is to be taken back to what the build does.

## Executed (after the step)
- `tsc --noEmit`: no error outside `src/ways/W7..W10` and `test/W7.*..W10.*` (those lines were left out, not read).
- `node --test` without `test/W7.*` to `test/W10.*`: 241 tests, 241 pass.
- `npm run build`: dist/app.js 378.5 kb; dist/index.html carries the new header line.
- `node test/e2e/run.mjs --playwright ~/toolchains/playwright`: 754 checks at 2 viewports, 0 failed. `screen.mjs`: 111, 0 failed. `pixels.mjs`: 30, 0 failed.
- `npm test` whole, with the neighbours' files as they were at that minute: tests 274 pass 274 fail 0 

## Seen beside, for the next step
- `src/ways/W7/index.ts` and `tone.ts` now exist (untracked); `tandem/W8/facts/F-0003-built.md` is new and `test/W8.model.test.ts` is being changed. Read `tandem/W7/CURRENT.md` and `tandem/W8/CURRENT.md` and run their own tests before writing a registry line; 7b goes with W8's line.
