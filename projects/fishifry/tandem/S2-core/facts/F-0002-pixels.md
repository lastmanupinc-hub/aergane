# F-0002 `input.pixels`: the web view decodes (S2-core step 2, 2026-12-27; the Sprite, Node 24.22.1, Chromium 161.0.8219.4 headless)

## Done in this step (trajectory item 4)
- New `app/src/platform/pixels.ts`. `webView()` is the page's engine (`createImageBitmap` and a canvas that is never attached to the page), or undefined in Node. `withPixels(input, view, limits?)` sets `input.pixels` and gives the input back; nothing is read until a way asks.
- One path for every source: the file's bytes are read through the input's own `read` (4 MiB a time), handed to the engine as a Blob typed by the core's own signature check, decoded, drawn on a canvas and read back. The page's content policy is unchanged (no `blob:` image is used).
- `src/ui/main.ts` puts pixels on every input it sends to the gate: one file, each file of a set (a fresh input, so a fresh decoding, each time a file is answered), a library pick, a capture.
- Gate (`src/core/gate.ts`): for a container that is not a picture, the input handed to the ways has no `pixels`. The input the caller holds is not changed.
- `src/core/types.ts`: `Raster` and `MediaInput.pixels` say the following; new type `PixelsRefusal`.

## What a way gets (W7, W8, W10)
- `input.pixels` is absent in Node, for a video, and in an engine without a decoder. A way that needs pixels and finds none answers NO_DETERMINISTIC_OUTCOME and says so. Its mathematics stays in pure functions over `Raster`; its tests hand rasters to them.
- `await input.pixels()` gives `{ width, height, data }`: RGBA, 8 bits, not premultiplied, rows top to bottom. It is the picture as the person sees it: upright (the orientation tag applied) and in sRGB (the colour profile applied). So a reversal written from it by `reversalOutput` shows the same way up and in the same colours as the file received.
- Decoded once for an input. Every call gives the same raster object, shared by the ways: read it, never write into it; a reversal is written into a new array.
- It rejects with an Error whose `code` is a `PixelsRefusal`, and whose message is written to be put in a finding:
  - `UNREADABLE`: the bytes could not be read whole through `read`.
  - `UNDECODABLE`: not a picture by its signature, or the engine cannot decode it (a format the device's engine has no decoder for, a DNG, a file cut short). The engine's own words are in the message.
  - `TOO_LARGE`: more than 128 MiB of file, or more than 16,777,216 pixels (4096 x 4096; 64 MiB of RGBA). The message names the limit. A 12-megapixel photo fits; a 48-megapixel one does not.
  - `NO_READBACK`: the engine gives no canvas, or does not hand back a fixed pattern as written (engines that alter canvas reads against fingerprinting). Then nothing is measured.
  A way catches these and answers NO_DETERMINISTIC_OUTCOME with the message as the condition. Uncaught, the gate would call it a defect of the way, which it is not.

## What "the same file gives the same raster" holds for
- The same engine: proved in Chromium for PNG and JPEG (below). The decoder is the engine's own, so two engines may round a JPEG differently by a level, and a colour profile is converted by the engine. From the raster on, everything is fishifry's fixed arithmetic. F-0010's rule 2 (the same F gives the same output bytes) is therefore proved per engine, not across Android and iOS; not run on a device.
- A pixel that is not fully opaque: alpha is exact, the colour is rounded, because a canvas keeps colour multiplied by alpha (measured: up to 106 levels at alpha 1, within 255/(2a) at every pixel). Every fully opaque pixel is exact. A received photo is opaque.
- How the engine is asked is fixed in code (`DECODE`: orientation from the image, not premultiplied, default colour conversion; `CONTEXT`: sRGB, read back from memory), so no default that differs between engines decides the raster.

## Executed (2026-12-27, after the step)
- `tsc --noEmit`: clean. `node --test` without the W7 files: 233 tests, 233 pass (218 before; 14 new in `test/pixels.test.ts`, with a web view made in Node; 1 new in `test/gate.test.ts`).
- `node test/e2e/pixels.mjs --playwright ~/toolchains/playwright`: 30 checks, 0 failed. The module as bundled, on a page with the app's own content policy: an opaque PNG of the core's writer comes back sample for sample; the same file twice gives the same raster; one input is decoded once; alpha as above; a JPEG written by the engine decodes to its size and the same twice; the same JPEG with orientation tag 6 comes back upright, each pixel the stored one turned; text, a video, a PNG cut short and a 3-byte JPEG are UNDECODABLE; both limits give TOO_LARGE; a 4096 x 4096 PNG (the limit) is decoded whole, sample for sample; through the gate a way reads a picture's pixels and a video has none; nothing is added to the page; console free of errors.
- `npm run build`: dist/app.js 372.1 kb. `node test/e2e/run.mjs --playwright ~/toolchains/playwright` on it: 672 checks at 2 viewports, 0 failed, W5 standing `answered`. (Its PARTITION still lists W1 to W7; item 6 changes that.)

## Open
- No frame source for a video: `pixels` stays absent there, and a reversal of a video has no rule (F-0001).
- Not run on a device: the decoder of Android's web view and of WKWebView, HEIC, a wide-gamut photo, memory at 16 megapixels on a phone.
- A picture above 16,777,216 pixels is refused, not scaled down: scaling would change what is measured. Decoding in tiles would lift the limit; not built.
