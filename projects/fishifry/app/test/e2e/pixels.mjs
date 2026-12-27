// `input.pixels` in a real engine: src/platform/pixels.ts, bundled as it is, on a page that carries the app's own
// content policy, in a headless browser. test/pixels.test.ts checks the same module with a web view made in Node;
// this run checks what only an engine can show: that it decodes, and that the same file gives the same raster.
//
//   node test/e2e/pixels.mjs --playwright ~/toolchains/playwright
//
// Playwright is not a dependency of the app (see run.mjs). Nothing is random: every picture is made from a fixed
// formula, by the core's PNG writer or by the engine's own JPEG writer.
//
// Exit code 0 when every check held, 1 otherwise. No server and no browser is left running.

import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { NOT_MEDIA, PLAIN_MP4 } from './fixtures.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const APP = resolve(HERE, '..', '..');

function argument(name) {
  const at = process.argv.indexOf(`--${name}`);
  return at >= 0 ? process.argv[at + 1] : undefined;
}

const given = argument('playwright') ?? process.env.FISHIFRY_PLAYWRIGHT;
if (!given) {
  console.error('Give the folder that holds Playwright: --playwright DIR, or FISHIFRY_PLAYWRIGHT=DIR.');
  process.exit(2);
}
const playwrightHome = resolve(given.startsWith('~/') ? join(homedir(), given.slice(2)) : given);
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync(join(playwrightHome, 'browsers'))) {
  process.env.PLAYWRIGHT_BROWSERS_PATH = join(playwrightHome, 'browsers');
}
const playwrightEntry = createRequire(join(playwrightHome, 'package.json')).resolve('playwright');
const { chromium } = (await import(pathToFileURL(playwrightEntry).href)).default;

// ---------- the page: the app's content policy, and the module as the app bundles it ----------

const shell = await readFile(join(APP, 'web', 'index.html'), 'utf8');
const policy = /<meta http-equiv="Content-Security-Policy"[^>]*>/.exec(shell)?.[0];
if (!policy) {
  console.error('web/index.html carries no content policy to run under.');
  process.exit(2);
}
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">${policy}<title>pixels</title></head><body><script src="/pixels.js"></script></body></html>`;

const bundle = await build({
  stdin: {
    contents: [
      "export { gate } from './src/core/gate.ts';",
      "export { fromBytes } from './src/core/input.ts';",
      "export { encodeRaster } from './src/core/png.ts';",
      "export { LIMITS, webView, withPixels } from './src/platform/pixels.ts';",
    ].join('\n'),
    resolveDir: APP,
    loader: 'ts',
  },
  bundle: true,
  format: 'iife',
  globalName: 'fishifryPixels',
  target: ['es2020'],
  platform: 'browser',
  write: false,
  logLevel: 'silent',
});
const script = bundle.outputFiles[0].text;

const asked = [];
const server = createServer((request, response) => {
  asked.push(request.url);
  if (request.url === '/') response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(html);
  else if (request.url === '/pixels.js') response.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' }).end(script);
  else response.writeHead(404).end();
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const origin = `http://127.0.0.1:${server.address().port}`;

// ---------- what runs in the page ----------

async function inPage({ notMedia, mp4 }) {
  const { gate, fromBytes, encodeRaster, LIMITS, webView, withPixels } = globalThis.fishifryPixels;
  const out = [];
  const check = (what, held, detail = '') => out.push({ what, held: held === true, detail: String(detail) });
  const view = webView();
  check('the page is a web view to decode with', view !== undefined);
  if (view === undefined) return out;

  const picture = (width, height, alpha) => {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i += 1) {
      data[i * 4] = (i * 7) & 0xff;
      data[i * 4 + 1] = (i * 13 + 5) & 0xff;
      data[i * 4 + 2] = (i * 29 + 11) & 0xff;
      data[i * 4 + 3] = alpha ? (i * 3) & 0xff : 255;
    }
    return { width, height, data };
  };
  const firstDifference = (a, b) => {
    if (a.length !== b.length) return `lengths ${a.length} and ${b.length}`;
    for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return `sample ${i}: ${a[i]} and ${b[i]}`;
    return '';
  };
  const pixelsOf = (name, bytes, limits) => withPixels(fromBytes(name, bytes), view, limits ?? LIMITS).pixels();
  const refusal = async (name, bytes, limits) => {
    try {
      const raster = await pixelsOf(name, bytes, limits);
      return { code: 'none', message: `a raster of ${raster.width} x ${raster.height}` };
    } catch (error) {
      return { code: error?.code, message: String(error?.message) };
    }
  };

  // 1. An opaque PNG of the core's writer: every sample comes back as written.
  const opaque = picture(64, 48, false);
  const opaquePng = encodeRaster(opaque);
  const first = await pixelsOf('opaque.png', opaquePng);
  check('opaque PNG: size', first.width === 64 && first.height === 48, `${first.width} x ${first.height}`);
  check('opaque PNG: a Uint8ClampedArray of width x height x 4', first.data instanceof Uint8ClampedArray && first.data.length === 64 * 48 * 4);
  check('opaque PNG: every sample as written', firstDifference(first.data, opaque.data) === '', firstDifference(first.data, opaque.data));

  // 2. The same file again, as a new input: the same raster, a new object. One input: one decoding.
  const second = await pixelsOf('opaque-again.png', opaquePng.slice());
  check('the same file gives the same raster', second !== first && firstDifference(second.data, first.data) === '', firstDifference(second.data, first.data));
  const input = withPixels(fromBytes('once.png', opaquePng), view);
  const [a, b] = await Promise.all([input.pixels(), input.pixels()]);
  check('one input is decoded once', a === b && (await input.pixels()) === a);

  // 3. A PNG with every alpha: alpha exact; a fully opaque pixel exact; in between, the colour is rounded.
  const clear = picture(64, 48, true);
  const clearPng = encodeRaster(clear);
  const seen = await pixelsOf('alpha.png', clearPng);
  let alphaExact = true;
  let opaqueExact = true;
  let rounded = true;
  let worst = 0;
  let worstAt = 0;
  for (let i = 0; i < 64 * 48; i += 1) {
    const alpha = clear.data[i * 4 + 3];
    if (seen.data[i * 4 + 3] !== alpha) alphaExact = false;
    for (let c = 0; c < 3; c += 1) {
      const off = Math.abs(seen.data[i * 4 + c] - clear.data[i * 4 + c]);
      if (alpha === 255 && off !== 0) opaqueExact = false;
      // Rounding a colour multiplied by alpha a, then dividing again, is off by at most 255 / (2a), rounded up.
      if (alpha > 0 && off > Math.ceil(255 / (2 * alpha)) + 1) rounded = false;
      if (alpha > 0 && off > worst) {
        worst = off;
        worstAt = alpha;
      }
    }
  }
  check('PNG with alpha: every alpha as written', alphaExact);
  check('PNG with alpha: every fully opaque pixel as written', opaqueExact);
  check('PNG with alpha: colour under partial alpha is rounded, at every pixel within what multiplying by alpha allows', rounded, `off by up to ${worst} at alpha ${worstAt}`);
  out.push({ what: `note: the largest colour difference under partial alpha was ${worst} levels, at alpha ${worstAt}`, held: true, detail: '' });
  const seenAgain = await pixelsOf('alpha-again.png', clearPng.slice());
  check('PNG with alpha: the same file gives the same raster', firstDifference(seenAgain.data, seen.data) === '', firstDifference(seenAgain.data, seen.data));

  // 4. A JPEG, written by the engine from the fixed picture: decoded to its size, and the same twice.
  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 64;
  const smooth = picture(96, 64, false);
  for (let i = 0; i < 96 * 64; i += 1) {
    const x = i % 96;
    const y = (i - x) / 96;
    smooth.data[i * 4] = x * 2;
    smooth.data[i * 4 + 1] = y * 3;
    smooth.data[i * 4 + 2] = (x + y) & 0xff;
  }
  canvas.getContext('2d').putImageData(new ImageData(smooth.data, 96, 64), 0, 0);
  const jpegBlob = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.9));
  const jpeg = new Uint8Array(await jpegBlob.arrayBuffer());
  check('the engine wrote a JPEG', jpeg[0] === 0xff && jpeg[1] === 0xd8 && jpeg[2] === 0xff, `${jpeg.length} bytes`);
  const j1 = await pixelsOf('a.jpg', jpeg);
  const j2 = await pixelsOf('a-again.jpg', jpeg.slice());
  check('JPEG: size', j1.width === 96 && j1.height === 64, `${j1.width} x ${j1.height}`);
  check('JPEG: fully opaque', j1.data.every((sample, at) => at % 4 !== 3 || sample === 255));
  check('JPEG: the same file gives the same raster', firstDifference(j2.data, j1.data) === '', firstDifference(j2.data, j1.data));
  let far = 0;
  for (let i = 0; i < j1.data.length; i += 1) far = Math.max(far, Math.abs(j1.data[i] - smooth.data[i]));
  check('JPEG: close to the picture it was written from', far <= 24, `off by up to ${far} levels`);

  // 5. The same JPEG with an orientation tag (6: turn a quarter clockwise to show it): the raster is upright.
  const exif = [
    0xff, 0xe1, 0x00, 0x22, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, // APP1, 34 bytes, "Exif\0\0"
    0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, // TIFF, little endian, first directory at 8
    0x01, 0x00, // one entry
    0x12, 0x01, 0x03, 0x00, 0x01, 0x00, 0x00, 0x00, 0x06, 0x00, 0x00, 0x00, // Orientation, SHORT, 1 value: 6
    0x00, 0x00, 0x00, 0x00, // no next directory
  ];
  const turned = new Uint8Array(jpeg.length + exif.length);
  turned.set(jpeg.subarray(0, 2), 0);
  turned.set(exif, 2);
  turned.set(jpeg.subarray(2), 2 + exif.length);
  const t = await pixelsOf('turned.jpg', turned);
  check('JPEG with an orientation tag: the raster is upright', t.width === 64 && t.height === 96, `${t.width} x ${t.height}`);
  let turnedRight = t.width === 64 && t.height === 96;
  for (let dy = 0; turnedRight && dy < 96; dy += 1) {
    for (let dx = 0; turnedRight && dx < 64; dx += 1) {
      const from = ((63 - dx) * 96 + dy) * 4;
      const to = (dy * 64 + dx) * 4;
      for (let c = 0; c < 4; c += 1) if (t.data[to + c] !== j1.data[from + c]) turnedRight = false;
    }
  }
  check('JPEG with an orientation tag: each pixel is the stored one, turned a quarter clockwise', turnedRight);

  // 6. Refusals, each with its code.
  const text = await refusal('notes.txt', new Uint8Array(notMedia));
  check('a text file: UNDECODABLE', text.code === 'UNDECODABLE' && /not a picture/.test(text.message), `${text.code}: ${text.message}`);
  const video = await refusal('clip.mp4', new Uint8Array(mp4));
  check('a video: UNDECODABLE', video.code === 'UNDECODABLE' && /is a video/.test(video.message), `${video.code}: ${video.message}`);
  const cut = await refusal('cut.png', opaquePng.slice(0, 60));
  check('a PNG cut short: UNDECODABLE, in the engine\'s words', cut.code === 'UNDECODABLE' && /engine cannot decode/.test(cut.message), `${cut.code}: ${cut.message}`);
  out.push({ what: `note: the engine's words for a PNG cut short: ${cut.message}`, held: true, detail: '' });
  const cutJpeg = await refusal('cut.jpg', jpeg.slice(0, 3));
  check('a JPEG of three bytes: UNDECODABLE', cutJpeg.code === 'UNDECODABLE', `${cutJpeg.code}: ${cutJpeg.message}`);
  const large = await refusal('opaque.png', opaquePng, { ...LIMITS, maxPixels: 64 * 48 - 1 });
  check('more pixels than the limit: TOO_LARGE', large.code === 'TOO_LARGE' && /64 x 48 \(3072 pixels\)/.test(large.message), `${large.code}: ${large.message}`);
  const heavy = await refusal('opaque.png', opaquePng, { ...LIMITS, maxBytes: opaquePng.length - 1 });
  check('more bytes than the limit: TOO_LARGE', heavy.code === 'TOO_LARGE', `${heavy.code}: ${heavy.message}`);

  // 7. A picture at the limit of this build: 4096 x 4096, decoded whole.
  const side = 4096;
  const big = { width: side, height: side, data: new Uint8ClampedArray(side * side * 4) };
  for (let i = 0; i < side * side; i += 1) {
    big.data[i * 4] = i & 0xff;
    big.data[i * 4 + 1] = (i >> 8) & 0xff;
    big.data[i * 4 + 2] = (i >> 16) & 0xff;
    big.data[i * 4 + 3] = 255;
  }
  const bigPng = encodeRaster(big);
  const bigBack = await refusal('big.png', bigPng, { ...LIMITS, maxPixels: side * side - 1 });
  check('4096 x 4096 with the limit one pixel lower: TOO_LARGE', bigBack.code === 'TOO_LARGE', `${bigBack.code}: ${bigBack.message}`);
  const whole = await pixelsOf('big.png', bigPng);
  check('4096 x 4096 (the limit): decoded whole, every sample as written', whole.width === side && whole.height === side && firstDifference(whole.data, big.data) === '', firstDifference(whole.data, big.data));

  // 8. Through the gate, as a way will meet it: a picture carries pixels, a video does not.
  const met = {};
  const way = {
    id: 'W7',
    async probe(given) {
      met[given.name] = given.pixels === undefined ? 'absent' : await given.pixels().then((raster) => `${raster.width} x ${raster.height}`);
      return [];
    },
  };
  await gate(withPixels(fromBytes('opaque.png', opaquePng), view), [way]);
  await gate(withPixels(fromBytes('clip.mp4', new Uint8Array(mp4)), view), [way]);
  check('through the gate: a way reads the pixels of a picture', met['opaque.png'] === '64 x 48', met['opaque.png']);
  check('through the gate: a video reaches a way without pixels', met['clip.mp4'] === 'absent', met['clip.mp4']);

  check('nothing was added to the page', document.body.children.length === 1 && document.querySelectorAll('canvas, img').length === 0);
  return out;
}

// ---------- the run ----------

let failed = 0;
let count = 0;
const browser = await chromium.launch();
try {
  console.log(`engine: ${browser.browserType().name()} ${browser.version()}`);
  const page = await browser.newPage();
  const complaints = [];
  page.on('console', (message) => {
    if (message.type() === 'error') complaints.push(message.text());
  });
  page.on('pageerror', (error) => complaints.push(String(error)));
  await page.goto(`${origin}/`);
  const results = await page.evaluate(inPage, { notMedia: [...NOT_MEDIA], mp4: [...PLAIN_MP4] });
  results.push({ what: 'the console stayed free of errors', held: complaints.length === 0, detail: complaints.join(' | ') });
  results.push({
    what: 'the server was asked for the page and the script, nothing else',
    held: JSON.stringify(asked.filter((url) => url !== '/favicon.ico')) === JSON.stringify(['/', '/pixels.js']),
    detail: asked.join(' '),
  });
  for (const result of results) {
    if (result.what.startsWith('note: ')) {
      console.log(`  ${result.what}`);
      continue;
    }
    count += 1;
    if (!result.held) {
      failed += 1;
      console.log(`  FAIL ${result.what}${result.detail ? `: ${result.detail}` : ''}`);
    }
  }
} finally {
  await browser.close();
  await new Promise((done) => server.close(done));
}
console.log(`${count} checks, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
