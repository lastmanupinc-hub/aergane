# F-0004 W8 in a browser engine, under the app's content policy (W8 sub agent, 2026-12-27 11:50 UTC)

## The run
- `app/test/W8.browser.mjs`: `node test/W8.browser.mjs --playwright ~/toolchains/playwright [--assets DIR] [--engine chromium]`. It bundles the way as the app does (esbuild, one classic script: the gate, `fromBytes`, `withPixels`, `way`), serves it from 127.0.0.1 with `w8/` beside the page (the files of `~/toolchains/w8-assets/app`), and asks the way through the gate on three pages, each with the app's content policy read from `app/web/index.html` and one directive changed. Exit code 0 when every check held. Not part of `npm test` (its name does not end in `.test.ts`).
- `projects/fishifry/fetch-w8` now also lays the pair's two JPEG files in `w8-assets/test/` (`original.jpg`, `modified.jpg`, SHA-256 as F-0001) beside the decoded `.rgba`; they were copied there by hand for this run, the script was not run again.
- Engine: Chromium headless shell 161.0.8219.4 (Playwright 1.66.1, `~/toolchains/playwright/browsers/chromium_headless_shell-1260`). Android's WebView is this engine family. Result: 28 checks, 0 failed, 47 s for the whole run.

## Measured on the page with the policy W8 needs
Policy: `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src data:; connect-src 'self'; base-uri 'none'; form-action 'none'`. `app/web/index.html` carries exactly this today (S2-core changed it).
- The edited picture as a JPEG file (`modified.jpg`, 3848x2565), decoded by the engine (`createImageBitmap`, 0.28 s): through the gate DETERMINISTIC_COMPLIANCE, basis `reversal`, by W8; classifier 0.986, movement up to 35.5 pixels; `reversalFault` finds nothing wrong with the output (the file says inside that it is an estimate).
- The same bytes as Node: the output is 29,616,097 bytes, SHA-256 `73f1ed04c77c0f62952d104eaf6896a706723724f45782d7d9be3e1a500096f2`: the value `test/W8.model.test.ts` holds from Node 24.22.1. Three times on the page (the JPEG; the JPEG again as a new input; Pillow's pixels handed in as the raster).
- The decoders agree on this file: Chromium's raster of `modified.jpg` has SHA-256 `4221d66c…0da6`, the same as Pillow 13.0.0's; 0 of 39,480,480 samples differ. One file, one pair of decoders: not a claim for every JPEG or for Safari (F-0010: "two engines may round a JPEG differently by a level"; then the output differs with the pixels, and the method is still the same).
- The picture before the edit (`original.jpg`): NO_DETERMINISTIC_OUTCOME, classifier 0.025, no output, no `edits`.
- Time for one probe on the Sprite, files fetched from the page's own address and hashed each time: 13.0 s, 12.7 s, 12.9 s when the face is reversed; 6.6 s when the classifier says no. Node took about 12 s and 6 s (F-0003).
- The page stands still: the longest time the page answered no timer was 6.3 to 6.6 s within one probe (one run of a large model is one call on the page's own thread). The screen must show that work is under way before the gate is called; a worker of the app's own is the remedy (F-0002: the runtime's proxy worker cannot work under the policy).
- Memory: the renderer process peaked at 674 MB after the first probe (script heap 228 MB afterwards) and at 798 MB by the end of the run, which also held the test's own copies (two rasters of 39 MB, three outputs). A 3848x2565 picture costs 39 MB a copy; the models cost what F-0002 says.
- Requests of the page: `/`, `/way.js`, `w8/ort.wasm.min.mjs`, `w8/ort-wasm-simd-threaded.mjs`, `w8/ort-wasm-simd-threaded.wasm`, `w8/yunet.onnx`, `w8/fal-global.onnx`, `w8/fal-local.onnx`, and the test's own pair. Every request went to the page's own address; the console stayed free of errors. Each file of `w8/` is fetched again at every probe (no copy is kept between probes): on a device these are the app's own files.

## The two policies that refuse (the way answers; nothing is thrown)
- Without `'wasm-unsafe-eval'` (`script-src 'self'`): NO_DETERMINISTIC_OUTCOME, "The trained model could not be started: this page may not compile WebAssembly (…)", requirement "The app's content policy with 'wasm-unsafe-eval' in script-src, which lets the page compile WebAssembly from its own files. The builder of this app." New in `app/src/ways/W8/models.ts`: `compileFault()` compiles the 31-byte SIMD probe before anything is fetched. Without it the runtime failed later and the finding blamed the device's memory.
- With `connect-src 'none'`: NO_DETERMINISTIC_OUTCOME, "this build does not carry ort.wasm.min.mjs (Failed to fetch)"; the requirement now also names `connect-src 'self'`.

## For S2-core
- Already taken by S2-core, seen in its working files on 2026-12-27 11:48 UTC: the registry line, the policy, `build.mjs` copying the assets to `dist/w8/`.
- `FISHIFRY_W8_ASSETS` has two meanings: `build.mjs` reads it as the `app` folder itself (`~/toolchains/w8-assets/app`); W8's test and the browser run read it as the folder fetch-w8 made (`~/toolchains/w8-assets`, holding `app/` and `test/`). W8's two files now accept both (a folder named `app` that holds `fal-local.onnx` is read as its parent). Nothing to change; do not point it anywhere else.
- A probe takes about 13 s on the Sprite and the page stands still for up to 6.6 s of it: see above.
- `W8.browser.mjs` asks `[W8]` alone through the gate on its own page. The app's own page (`dist/`, the screen, all registered ways) is `test/e2e/run.mjs`'s to cover.

## Open
- WebKit (the engine of iOS's WKWebView): not installed in `~/toolchains/playwright` (Chromium only). `--engine webkit` is ready in the script; it needs `playwright install webkit` and the system libraries it names. It would measure the same bytes on a second engine and Safari's JPEG decode against Chromium's.
- A phone: not in reach (F-0011). Time, memory near 700 MB in a web view, and the same bytes on a phone are not measured.
- `crypto.subtle` (W8 hashes every file with it before use) exists only in a secure context. Android's shell serves `https://localhost`; whether iOS's `capacitor://localhost` counts is not verified here. Where it is absent the way answers NO_DETERMINISTIC_OUTCOME ("could not be started") and nothing breaks; a SHA-256 of W8's own in `models.ts` would remove the dependency.
- Signs of full generation for `un-ai` (F-0001's small detectors: `Deckard618/imdet` `pe_tiny/model.onnx` 12.5 MB Apache-2.0; Community Forensics int8 37 MB MIT): none fetched or measured yet.
- Video, smaller weights, YuNet against dlib crops, refusals R-1 to R-3 for the primary agent: as F-0003.

## Executed (the Sprite, 2026-12-27 11:50 UTC)
- `node test/W8.browser.mjs --playwright ~/toolchains/playwright`: 28 checks, 0 failed.
- `FISHIFRY_W8_REQUIRED=1 node --test "test/W8.*.test.ts"`: 11 tests, 11 pass. `npm run typecheck`: clean (with the other sub agents' working files as they stood).
