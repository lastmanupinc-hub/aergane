# F-0001 the core at F-0010's contract (S2-core step 1, 2026-12-27; the Sprite, Node 24.22.1)

## Done in this step (trajectory items 1, 2, 3)
- W5 registered: `app/src/ways/registry.ts` exports it. Its "Integration needs" settled so far: the validation time stays W5's own (the device clock, read once per probe; every W5 finding states the day and its source), written in the registry's comment; a reversal reads no clock. Left for the screen step: W5's wording (COMPLIANCE without output = the file is its own original; with output = the file the record carries; VIOLATION = generated, nothing earlier exists; the signer's name is in the condition and is shown).
- Gate (`app/src/core/gate.ts`): `basisOf(finding)` and `BASES` exported. A basis comes only with DETERMINISTIC_COMPLIANCE; 'original' needs `output` or `deviceOutput`; 'record' has neither; 'reversal' needs `output` (in memory), one or more `edits`, a `method`, and a file that says what it is. `edits` and `method` may come with any state and must be whole (kind, where, measure not empty; name, version not empty; `weights` 64 hex digits, lower case). Anything else counts as a failed way. Deciding findings: original, record, reversal, then way order; `findings` stays in way order.
- PNG encoder moved to `app/src/core/png.ts` (`src/ways/W4/png.ts` is gone; W4 imports the core's and writes the same bytes): `encodePng(width, height, samples, { channels: 3 | 4, text })`, `encodeRaster(raster, text)` (RGB when no pixel is transparent, else RGBA), `pngText(bytes)` reads the fields back, `crc32`. A text field is a tEXt chunk for ASCII, iTXt (UTF-8, uncompressed) otherwise, written between IHDR and IDAT. Stored deflate blocks, as before: the same input gives the same bytes; a file is about 3 or 4 bytes a pixel.
- New `app/src/core/reversal.ts`, the one place a reversal's file and wording are made:
  - `reversalOutput(raster, method, edits)` returns `{ bytes, mime: 'image/png', note }`. The PNG carries `Software` = `fishifry` and `Description` = `reversalStatement(method, edits)` ("Reversed (estimate) by fishifry. This is not the original. ..." with the method line and one line an edit). The note says estimate, not the original, not proof of who is in the picture.
  - The gate reads the file back (`reversalFault`): mime `image/png`, `Software` is fishifry, `Description` equals the statement for exactly the finding's method and edits, the note contains "estimate". So M2 holds in code: a reversal that does not say it is one is never returned.
  - Also exported for the screen: `methodLine`, `editLine`, `reversalNote`, `ESTIMATE`, `MADE_BY`, `REVERSAL_MIME`.

## How a way W7 to W10 plugs in
- Its folder exports `way` (`{ id, probe(input) }`); one line in `registry.ts` registers it (S2-core writes that line).
- A reversal finding: `{ way, operation, state: 'DETERMINISTIC_COMPLIANCE', condition, evidence: [one or more], basis: 'reversal', edits, method, output: reversalOutput(raster, method, edits) }`.
- An edit found that cannot be reversed, or signs of generation without proof: `NO_DETERMINISTIC_OUTCOME` with `edits` (and `method`), a `requirement`, no output.
- An earlier copy found (W9): COMPLIANCE with `output`, basis 'original' (stated or left out). A generator's mark (W10): `DETERMINISTIC_VIOLATION` for un-ai, with evidence.
- A reversal of a video has no rule yet: the gate asks for `image/png`. It is added when a frame source exists.

## Executed (2026-12-27, after the step)
- `tsc --noEmit`: clean. `node --test "test/*.test.ts"`: 240 tests, 240 pass (227 before; 7 new in `test/png.test.ts`, 6 new in `test/contract.test.ts`).
- `npm run build`: dist/app.js 365.3 kb with W5 in it. The demo service serves this dist; the end-to-end run has not been repeated on it yet.

## Not yet done (in order)
4. `input.pixels` set by the web platform for pictures (`src/platform`, `src/ui/main.ts`): decode in the web view, RGBA not premultiplied, the same file giving the same raster.
5. The screen (`src/ui/flow.ts`, `main.ts`, `web/`): "Reversed (estimate)" apart from "Returned" and "Nothing to undo" (use `basisOf`); show `edits` and `method` (`editLine`, `methodLine`), also on a NO_DETERMINISTIC_OUTCOME finding that names edits; W5's wording above.
6. `src/core/considered.ts` and `test/considered.test.ts`: W7 no longer closed; W8, W9, W10 known; `test/e2e/run.mjs` PARTITION lists W1 to W7 and must follow.
7. Texts that state the superseded limits: the gate's own UNSETTLED condition and requirement (`core/gate.ts`; `test/gate.test.ts` asks that the requirement includes "original"), comments naming F-0005 (`core/considered.ts`, `ui/flow.ts`, `test/gate.test.ts`, `test/integration.test.ts`, `ways/W5/index.ts`), the screen's text, `package.json` description. Not `demo/site/index.html`, not `README.md`.
8. Then: typecheck, test, build, the end-to-end run (`facts/tandem/integration/log.md`; Playwright at `~/toolchains/playwright`), `projects/fishifry/build-android`, and the registry lines for W7 to W10 as their folders appear.

## The check while neighbours write
W7 and W8 are being written in the same tree. A check of this door leaves out type errors and tests under `src/ways/W7..W10` and `test/W7.*..W10.*` until the final run, which takes everything.
