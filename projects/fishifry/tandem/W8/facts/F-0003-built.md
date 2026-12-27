# F-0003 W8 as built and measured: face reshaping found and reversed by FALdetector, on the device's engine (W8 sub agent, 2026-12-27 11:33 UTC)

## Selected
- One edit, one model: face reshaping, by FALdetector (F-0001). It is the only published model with weights that both finds an edit and reverses it under a licence that allows this use (Apache-2.0). Its classifier decides whether a face was warped; its flow predictor gives the field the reversal reads the picture back along.
- Face boxes: YuNet (MIT). Runtime: onnxruntime-web 1.31.1, WebAssembly only, one thread, fixed-width SIMD (F-0002). Host H1 (the device). H2 and H3 untaken.
- Not selected, each with what would open it (F-0001): body reshaping (no model exists), smoothing and AI retouching (authors have not released code or weights), colour filters (weights deleted, non-commercial, or behind a relay page; none says whether a filter is there), AI fill (nothing can return what was under it), full generation (score-only detectors, not yet measured).

## In the home
- `projects/fishifry/fetch-w8`: fetches every file against a fixed SHA-256 (checkpoints, the authors' two network sources, the pair, YuNet, the runtime's npm tarball, three licence texts), converts the checkpoints to ONNX in `~/toolchains/w8-venv` (torch 2.16.0+cpu, onnx 1.24.0) and checks the converted files against fixed SHA-256, writes `~/toolchains/w8-assets/app/` (what ships: `fal-local.onnx`, `fal-global.onnx`, `yunet.onnx`, `ort.wasm.min.mjs`, `ort-wasm-simd-threaded.mjs`, `ort-wasm-simd-threaded.wasm`, `LICENSES.txt`, `manifest.json`) and `~/toolchains/w8-assets/test/` (the pair decoded to RGBA by Pillow 13.0.0). Run three times here: the conversion gave the same bytes each time (local `3318…cfb2`, global `107e…bda3`). Nothing fetched is in the home.
- `app/src/ways/W8/`: `math.ts` (own exp, cubic resize, tensor, flow statistics, the reversal inside a box; only + - * / sqrt floor, so one result on every engine), `face.ts` (YuNet's input and output, one box a face, the authors' crop), `models.ts` (file identities, the engine check, hashing each file before use, the runtime's flags, where the files are loaded from), `index.ts` (`way`, `makeWay`, `read`, the findings).
- `app/test/W8.math.test.ts` (8 tests, no model needed) and `app/test/W8.model.test.ts` (3 tests on the real models; skipped with a message where the assets are absent, failing instead when `FISHIFRY_W8_REQUIRED=1`).

## The method, as built
1. `input.pixels()`. The picture is asked of YuNet twice, fitted into 640 and into 320 (its card: faces "between around 10x10 to 300x300"; a face that fills the picture is in range only at 320). Score from 0.9, overlap above 0.3 is one face. The four largest faces are judged.
2. Crop: a square on YuNet's box (side the mean of its two sides), widened as the authors widen theirs (`wid // 2.5` left, right, below; `wid // 1.5` above), cut at the picture's edge. A crop under 100 pixels on its shorter side is not judged.
3. The crop at shorter side 400, longer side in proportion down to a multiple of 8, by W8's own cubic resize; normalised as the authors do.
4. Classifier: `sigmoid(logit)`. Under 0.5: no warp found, the flow predictor is not asked.
5. Flow predictor: a field (u, v). Under 1 pixel of largest movement at the model's scale: signs only, named in `edits`, nothing returned.
6. Reversal: the pixel at (x, y) is read from (x + u, y + v), cubic (a = -0.75), as the authors' `warp`. Two things are fishifry's own: the field is carried to the crop's full size so the picture keeps its resolution (the authors return the 400-pixel crop), and in the outer sixteenth of the crop the movement fades to zero so no edge shows. Outside the crops no byte changes. Output: the whole picture as PNG by `core/reversal.ts` `reversalOutput`.
- Findings: `unfilter` (reshaping is a filter in F-0010's words): COMPLIANCE with basis `reversal`, `edits` (which face, its rectangle, where the movement is largest, the classifier's value, the movement in pixels), `method` (name with the runtime, version `W8.1`, `weights` = SHA-256 of `fal-local.onnx`), or NO_DETERMINISTIC_OUTCOME (no face; no warp found; signs only; video; no decoder; engine without SIMD; a file missing or with another SHA-256; the model failing, for example out of memory). `un-ai`: always NO_DETERMINISTIC_OUTCOME, saying nothing was looked for and what would change that. Nothing is thrown.

## Measured on the Sprite (Node 24.22.1, the runtime that ships, one thread)
- The pair is the authors' own: `examples/modified.jpg` is `examples/original.jpg` after Photoshop's Face-Aware Liquify (F-0001), 3848x2565.
- Edited picture: one face, crop (1261, 217) to (3565, 2564); classifier 0.986; largest movement 6.16 pixels at the model's scale (35.5 pixels of the picture), mean 0.21. Reversed.
- Against the picture before the edit, inside the crop: the edited picture 30.88 dB (mean squared error 53.10); the reversal 33.26 dB (30.69). 2.38 dB nearer. An estimate: not the original.
- Picture before the edit: one face, classifier 0.025: no edit found, nothing returned.
- Same bytes: the output for the edited picture is 29,616,097 bytes, SHA-256 `73f1ed04c77c0f62952d104eaf6896a706723724f45782d7d9be3e1a500096f2`, in two sessions of one process and in two separate processes; the test compares against that value when the pair's pixels are the measured ones (SHA-256 of the RGBA `4221d66c…0da6`).
- Time for that picture: about 12 s for one probe (YuNet twice, classifier, flow predictor, resize, reversal, PNG); about 6 s when the classifier says no.
- A known warp made in the test itself (a bump of up to 7 pixels on a fixed pattern) and undone by the opposite field: at least four times nearer by mean squared error.
- `FISHIFRY_W8_REQUIRED=1 npm test`: 274 tests, 274 pass. `npm run typecheck`: clean. esbuild bundles `ways/W8/index.ts` (36.9 kb; the runtime stays a separate file loaded by address).

## For S2-core (W8 did not touch the registry, the core, the screen or the build)
- Registry line, `app/src/ways/registry.ts`: `export { way as W8 } from './W8/index.ts';`
- Build step: run `projects/fishifry/fetch-w8`, then copy `~/toolchains/w8-assets/app/` to `dist/w8/` (the web build and both shells; `build-android` too). The way loads `w8/<file>` relative to the page (`document.baseURI`). It adds 180 MB to each package (models 165 MB, runtime 15 MB). Without the folder the way answers NO_DETERMINISTIC_OUTCOME naming the missing file; nothing breaks.
- Content policy of `app/web/index.html`: `script-src 'self' 'wasm-unsafe-eval'` (compiling WebAssembly; the runtime module is imported from `'self'`), `connect-src 'self'` (fetching the models and the `.wasm` from the app's own files). No other host is asked.
- `LICENSES.txt` must stay beside the models (Apache-2.0 section 4: the licence, the notices, the statement of changes, which the file carries). The screen should offer it (an "about" line or link).
- Screen: a probe of W8 takes seconds on the Sprite and more on a phone, on the page's own thread (the runtime's proxy worker cannot work under the content policy, F-0002). Show that work is under way before calling the gate; a worker of the app's own is the later remedy. `core/considered.ts`: W8 `answered` when it returns findings; its `edits` under NO_DETERMINISTIC_OUTCOME ("signs only") should be shown.
- `Finding.method.weights` holds one SHA-256 (the flow predictor's). The classifier's and the detector's are in `evidence`.

## Open (what a later step takes)
- Not run in a browser or a web view: the same way under Chromium with the page's content policy (Playwright is at `~/toolchains/playwright`), with the browser's own decode feeding `input.pixels`. Node proves the arithmetic and the runtime, not the loading by address or the policy.
- Not run on a phone (none in reach, no emulator: F-0011): time, the 400 MB a model needs while it runs, and the same bytes on a phone against the Sprite. On iOS 16.0 to 16.3 the way answers that the engine lacks SIMD.
- Video: `input.pixels` is absent for a video, and the way says so. Missing: a frame source (decoded frames in order as rasters) and a writer for the reversed frames; at about 10 s a frame on this host a video is minutes of work a second.
- Size: 16-bit or 8-bit weights would halve or quarter the models and change the arithmetic; not measured.
- Whether YuNet's crop matches the authors' dlib crop closely enough on other faces: one pair measured. The authors' own result for the pair (`out/warped.jpg`) was not compared.
- Signs of full generation in `edits` (F-0001's small detectors): none fetched or measured; the `un-ai` finding says nothing was looked for.
- For the primary agent: refusals R-1, R-2, R-3 of F-0001 (licences that forbid or may forbid this use) are not filed as boundaries yet; none is needed by what was built.
