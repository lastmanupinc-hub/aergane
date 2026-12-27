# F-0003 the screen shows a reversal as an estimate (S2-core step 3, 2026-12-27; the Sprite, Node 24.22.1, Chromium 161.0.8219.4 headless)

## Done in this step (trajectory item 5)
- The words (`app/src/ui/flow.ts`), one place for the answer, the status line, the row of a set and the tally:
  - `BASIS_WORDS`: original "Returned", record "Nothing to undo", reversal "Reversed (estimate)".
  - `basesOf(verdict)`, `leadingBasis(verdict)`: a verdict is worded by the strongest basis among its deciding findings (original, record, reversal). So `headline` says "Reversed (estimate)" only when no original and no record was found; an original beside an estimate is headlined "Returned".
  - `findingWords(finding)`: one finding in the same words. When the deciding findings have more than one basis, the card heads each finding with its own words, so an estimate never stands unmarked under "Returned".
  - `foundShown(finding)`: the edits (`editLine`) and the method (`methodLine`), for any state. Label "Edits found and reversed" for a reversal, "Found in the picture, not reversed" for every other finding that names edits (a NO_DETERMINISTIC_OUTCOME finding with signs of an edit, or of generation without proof).
  - `basisNote(finding)`: the screen's own line. Record: "The file you chose is its own original for this step: its record proves no such step was applied. No other file is returned." Reversal: computed from the file alone; shows that the file was edited and how it may have looked before; not the original; not proof of who is in the picture (GOALS.md, approved 2026-12-27).
  - `Summary.basis` (per operation) and `Tally.reversed`: a row of a set and the tally count an estimate apart ("1 reversed (estimate)"), never among the returned.
- What is drawn (`app/src/ui/render.ts`, new: the element builders moved out of `main.ts`, which now only runs the flows):
  - A card and a finding carry `data-basis`; a card worded as a reversal has a dashed edge, as has its chip in a set.
  - A reversal is shown (GOALS.md: "shows the reversed photo as an estimate, and says so"): a `figure.reversal` headed "Reversed (estimate)", the picture on a canvas, the screen's line under it. The canvas is drawn from the bytes that would be saved (`createImageBitmap` of a Blob, no image address, so the content policy is unchanged), scaled down to 1024 on the longer side (`PREVIEW_SIDE`); the saved file keeps every pixel. When the engine cannot draw it, the words stay, a line says the picture could not be shown, and the file can still be saved.
  - The button reads "Save the estimate NAME (size)"; the name says it too: `outputName(source, way, mime, true)` gives `photo.fishifry-W8-reversed-estimate.png` (`app/src/core/name.ts`).
- W5's wording: the record line above; a file the record carries speaks through W5's own output note; a generated file through W5's own condition and requirement (which name the signer). Nothing else was needed.

## What a way W7 to W10 gets on the screen, with no code of its own
- Reversal finding (built with `reversalOutput`): headline or finding words "Reversed (estimate)", its edits, its method with the SHA-256 of the weights, the picture, the note, the save button.
- NO_DETERMINISTIC_OUTCOME with `edits` and `method`: "Found in the picture, not reversed", the method, the requirement. Keep each edit's `kind`, `where`, `measure` short and plain: they are shown as one line an edit.
- VIOLATION (W10): "Nothing earlier exists" with its condition and evidence; `edits` and `method`, when given, are shown as found, not reversed.

## Executed (after the step)
- `npm run typecheck`: clean (with the neighbour's `src/ways/W8` in the tree). `npm test`: 261 tests, 261 pass (6 new in `test/flow.test.ts`; the W7 files included).
- `npm run build`: dist/app.js 376.9 kb.
- New browser run `node test/e2e/screen.mjs --playwright ~/toolchains/playwright [--shots DIR]`: 111 checks at 2 viewports (phone 390x844, desktop 1280x800), 0 failed. `render.ts` as bundled, on a page with the app's own content policy and style sheet, fixed ways through the real gate: an estimate alone (headline, edits, method, picture drawn sample for sample, caption, save label, the downloaded file's name and its `Software` and `Description` fields, the chip); signs not reversed on a NO_DETERMINISTIC_OUTCOME finding; an estimate beside a returned original and a record; a 2048 x 1024 estimate shown at 1024 x 512 and inside the screen; a reversal whose picture data cannot be decoded; no `img`; console free of errors.
- `test/e2e/run.mjs`: 672 checks, 0 failed. `test/e2e/pixels.mjs`: 30 checks, 0 failed.

## Open
- No registered way makes a reversal yet, so `run.mjs` (the whole app) shows none; `screen.mjs` is the proof until W7 or W8 is registered. Then a fixture of theirs belongs in `run.mjs`.
- A returned original (basis `original`) is not drawn, only saved: its format may be one the engine cannot decode.
- A reversal of a video has no rule and no screen (F-0001).
- Not run on a device: the canvas at 1024 pixels in Android's web view and WKWebView, saving a reversal through the Filesystem and Share plugins.
