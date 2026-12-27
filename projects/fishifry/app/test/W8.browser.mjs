// W8 in a real engine: the way as the app bundles it, on a page that carries the app's content policy, in a headless
// browser. The engine's own decoder feeds `input.pixels`; the models and the runtime are loaded by address from `w8/`
// beside the page, as on a device. test/W8.model.test.ts proves the arithmetic and the runtime in Node; this run
// proves what only an engine can show: the loading by address, the content policy, the browser's decode, the time
// the page stands still, and that the engine gives the bytes Node gives.
//
//   node test/W8.browser.mjs --playwright ~/toolchains/playwright [--assets ~/toolchains/w8-assets] [--engine chromium]
//
// Playwright is not a dependency of the app (see test/e2e/run.mjs). The models, the runtime and the pair come from
// `projects/fishifry/fetch-w8`. Nothing is random. The clock is read by this run only, to time the way; the way
// reads none.
//
// Three pages, one content policy each:
//   /            the policy W8 needs: the app's own, with 'wasm-unsafe-eval' in script-src and connect-src 'self'
//   /no-compile  without 'wasm-unsafe-eval': the way must answer and name the policy, not throw
//   /no-fetch    with connect-src 'none': the way must answer and name the files, not throw
//
// Exit code 0 when every check held, 1 otherwise. No server and no browser is left running.

import { createServer } from 'node:http';
import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const HERE = dirname(fileURLToPath(import.meta.url));
const APP = resolve(HERE, '..');

function argument(name) {
  const at = process.argv.indexOf(`--${name}`);
  return at >= 0 ? process.argv[at + 1] : undefined;
}
const home = (path) => resolve(path.startsWith('~/') ? join(homedir(), path.slice(2)) : path);

const given = argument('playwright') ?? process.env.FISHIFRY_PLAYWRIGHT;
if (!given) {
  console.error('Give the folder that holds Playwright: --playwright DIR, or FISHIFRY_PLAYWRIGHT=DIR.');
  process.exit(2);
}
const playwrightHome = home(given);
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync(join(playwrightHome, 'browsers'))) {
  process.env.PLAYWRIGHT_BROWSERS_PATH = join(playwrightHome, 'browsers');
}
const engineName = argument('engine') ?? 'chromium';
const playwright = (await import(pathToFileURL(createRequire(join(playwrightHome, 'package.json')).resolve('playwright')).href)).default;
const engine = playwright[engineName];
if (!engine) {
  console.error(`Playwright has no engine named ${engineName}.`);
  process.exit(2);
}

// The folder fetch-w8 made (it holds app/ and test/). build.mjs gives FISHIFRY_W8_ASSETS to the app/ folder inside
// it, so that is read as its parent.
const namedAssets = home(argument('assets') ?? process.env.FISHIFRY_W8_ASSETS ?? '~/toolchains/w8-assets');
const assets = basename(namedAssets) === 'app' && existsSync(join(namedAssets, 'fal-local.onnx')) ? dirname(namedAssets) : namedAssets;
const PAIR_FILES = ['modified.jpg', 'original.jpg', 'modified.rgba'];
for (const file of PAIR_FILES) {
  if (!existsSync(join(assets, 'test', file))) {
    console.error(`W8's test pair is not in ${join(assets, 'test')} (${file}): run projects/fishifry/fetch-w8`);
    process.exit(2);
  }
}
if (!existsSync(join(assets, 'app', 'fal-local.onnx'))) {
  console.error(`W8's models are not in ${join(assets, 'app')}: run projects/fishifry/fetch-w8`);
  process.exit(2);
}
const APP_FILES = readdirSync(join(assets, 'app'));

/** Measured in Node on the Sprite (test/W8.model.test.ts): the edited picture's pixels as Pillow decodes them, and W8's output for them. */
const PAIR = {
  modified: '4221d66cfedd217eec92719dfbbf64d812b083efe0de1077b897555fbaab0da6',
  reversed: '73f1ed04c77c0f62952d104eaf6896a706723724f45782d7d9be3e1a500096f2',
};

// ---------- the pages: the app's content policy, with one directive changed at a time ----------

const shell = await readFile(join(APP, 'web', 'index.html'), 'utf8');
const shippedRaw = /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(shell)?.[1];
if (!shippedRaw) {
  console.error('web/index.html carries no content policy to run under.');
  process.exit(2);
}
const directives = (policy) => policy.split(';').map((part) => part.trim()).filter(Boolean);
const withDirective = (policy, name, value) =>
  directives(policy).map((part) => (part.split(/\s+/)[0] === name ? `${name} ${value}` : part)).join('; ');
const shipped = directives(shippedRaw).join('; ');
const SCRIPT_NEEDED = "'self' 'wasm-unsafe-eval'";
const needed = withDirective(withDirective(shipped, 'script-src', SCRIPT_NEEDED), 'connect-src', "'self'");
const POLICIES = {
  '/': needed,
  '/no-compile': withDirective(needed, 'script-src', "'self'"),
  '/no-fetch': withDirective(needed, 'connect-src', "'none'"),
};
const html = (policy) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><title>W8</title></head><body><script src="/way.js"></script></body></html>`;

const bundle = await build({
  stdin: {
    contents: [
      "export { gate } from './src/core/gate.ts';",
      "export { fromBytes } from './src/core/input.ts';",
      "export { encodeRaster } from './src/core/png.ts';",
      "export { reversalFault } from './src/core/reversal.ts';",
      "export { webView, withPixels } from './src/platform/pixels.ts';",
      "export { way } from './src/ways/W8/index.ts';",
      "export { sha256 } from './src/ways/W8/models.ts';",
    ].join('\n'),
    resolveDir: APP,
    loader: 'ts',
  },
  bundle: true,
  format: 'iife',
  globalName: 'fishifryW8',
  target: ['es2020'],
  platform: 'browser',
  write: false,
  logLevel: 'silent',
});
const script = bundle.outputFiles[0].text;

const TYPES = { '.mjs': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.jpg': 'image/jpeg' };
const asked = [];
const server = createServer((request, response) => {
  const url = request.url ?? '';
  asked.push(url);
  const file = (path) => {
    const type = TYPES[/\.[a-z]+$/.exec(path)?.[0] ?? ''] ?? 'application/octet-stream';
    response.writeHead(200, { 'content-type': type, 'content-length': statSync(path).size });
    createReadStream(path).pipe(response);
  };
  if (POLICIES[url] !== undefined) response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(html(POLICIES[url]));
  else if (url === '/way.js') response.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' }).end(script);
  else if (url.startsWith('/w8/') && APP_FILES.includes(url.slice(4))) file(join(assets, 'app', url.slice(4)));
  else if (url.startsWith('/pair/') && PAIR_FILES.includes(url.slice(6))) file(join(assets, 'test', url.slice(6)));
  else response.writeHead(404).end();
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const origin = `http://127.0.0.1:${server.address().port}`;

// ---------- what runs in the page ----------

async function inPage({ stage, pair }) {
  const W = globalThis.fishifryW8;
  const out = { checks: [], notes: [], numbers: {} };
  const check = (what, held, detail = '') => out.checks.push({ what, held: held === true, detail: String(detail) });
  const view = W.webView();
  check(`${stage}: the page is a web view to decode with`, view !== undefined);
  if (view === undefined) return out;

  // The longest time the page did not answer a timer: what a person sees as a screen that stands still.
  let last = performance.now();
  let stall = 0;
  setInterval(() => {
    const now = performance.now();
    stall = Math.max(stall, now - last);
    last = now;
  }, 50);
  const stalled = () => {
    const now = performance.now();
    const worst = Math.max(stall, now - last);
    stall = 0;
    last = now;
    return worst / 1000;
  };
  const ask = async (input) => {
    stalled();
    const from = performance.now();
    const result = await W.gate(input, [W.way]);
    return { result, seconds: (performance.now() - from) / 1000, stall: stalled() };
  };
  const mine = (verdict) => verdict.findings.find((finding) => finding.way === 'W8');
  const hashOf = (bytes) => W.sha256(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  const bytesOf = async (path) => new Uint8Array(await (await fetch(path)).arrayBuffer());

  if (stage === 'no-compile' || stage === 'no-fetch') {
    // A fixed small picture made on the page: the policy is met before any model is.
    const width = 64, height = 48;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i += 1) {
      data[i * 4] = (i * 7) & 0xff;
      data[i * 4 + 1] = (i * 13 + 5) & 0xff;
      data[i * 4 + 2] = (i * 29 + 11) & 0xff;
      data[i * 4 + 3] = 255;
    }
    const { result } = await ask(W.withPixels(W.fromBytes('small.png', W.encodeRaster({ width, height, data })), view));
    const finding = mine(result.unfilter);
    out.numbers.finding = { state: finding?.state, condition: finding?.condition, requirement: finding?.requirement };
    check(`${stage}: unfilter is NO_DETERMINISTIC_OUTCOME by W8's own finding, nothing returned`, result.unfilter.state === 'NO_DETERMINISTIC_OUTCOME' && finding !== undefined && finding.output === undefined, JSON.stringify(out.numbers.finding));
    const names = stage === 'no-compile'
      ? /may not compile WebAssembly/.test(finding?.condition ?? '') && /wasm-unsafe-eval/.test(finding?.requirement ?? '')
      : /does not carry/.test(finding?.condition ?? '') && /connect-src 'self'/.test(finding?.requirement ?? '');
    check(`${stage}: the finding names the cause and what the builder must change`, names, JSON.stringify(out.numbers.finding));
    check(`${stage}: un-AI is NO_DETERMINISTIC_OUTCOME`, result.unAi.state === 'NO_DETERMINISTIC_OUTCOME');
    return out;
  }

  const reversal = async (label, input) => {
    const { result, seconds, stall: still } = await ask(input);
    const finding = result.unfilter.deciding[0];
    const good =
      result.unfilter.state === 'DETERMINISTIC_COMPLIANCE' && finding?.way === 'W8' && finding.basis === 'reversal' &&
      finding.output !== undefined && finding.method !== undefined && Array.isArray(finding.edits) && finding.edits.length >= 1;
    check(`${label}: through the gate, DETERMINISTIC_COMPLIANCE with basis reversal by W8`, good, `${result.unfilter.state}: ${mine(result.unfilter)?.condition}`);
    if (!good) return undefined;
    const fault = W.reversalFault(finding.output, finding.method, finding.edits);
    check(`${label}: the output file says inside that it is an estimate, by which method`, fault === undefined, fault);
    check(`${label}: un-AI is NO_DETERMINISTIC_OUTCOME`, result.unAi.state === 'NO_DETERMINISTIC_OUTCOME');
    const sha256 = await hashOf(finding.output.bytes);
    return { seconds, still, bytes: finding.output.bytes.length, sha256, mime: finding.output.mime, edits: finding.edits, first: finding.evidence[0], weights: finding.method.weights };
  };

  if (stage === 'first') {
    // A. The edited picture as a person receives it: a JPEG file, decoded by this engine.
    const jpeg = await bytesOf('/pair/modified.jpg');
    const input = W.withPixels(W.fromBytes('modified.jpg', jpeg), view);
    const from = performance.now();
    const raster = await input.pixels();
    out.numbers.decodeSeconds = (performance.now() - from) / 1000;
    out.numbers.size = `${raster.width} x ${raster.height}`;
    out.numbers.rasterSha256 = await hashOf(raster.data);
    out.numbers.A = await reversal('edited JPEG, the engine decodes', input);
    out.numbers.scriptHeapMB = performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : undefined;
    globalThis.w8Kept = { jpeg, raster, sha256: out.numbers.A?.sha256 };
    return out;
  }

  // stage 'rest'
  const { jpeg, raster, sha256: firstHash } = globalThis.w8Kept;

  // B. The same file again, as a new input: the same bytes.
  const again = await reversal('the same JPEG again', W.withPixels(W.fromBytes('modified.jpg', jpeg.slice()), view));
  out.numbers.B = again;
  check('the same file gives the same bytes, twice on one page', again !== undefined && again.sha256 === firstHash, `${again?.sha256} and ${firstHash}`);

  // C. The pixels Node measured on (Pillow's decode of the same file), handed to the way on this page: the engine
  //    must give the file Node gave, byte for byte.
  const file = await bytesOf('/pair/modified.rgba');
  const head = new DataView(file.buffer, 0, 8);
  const width = head.getUint32(0, true), height = head.getUint32(4, true);
  const pillow = { width, height, data: new Uint8ClampedArray(file.buffer, 8, width * height * 4) };
  const pillowHash = await hashOf(pillow.data);
  check('the pixels Node measured on are the ones served', pillowHash === pair.modified, pillowHash);
  let differing = 0, worst = 0;
  if (raster.width === width && raster.height === height) {
    for (let i = 0; i < pillow.data.length; i += 1) {
      const off = Math.abs(pillow.data[i] - raster.data[i]);
      if (off !== 0) differing += 1;
      if (off > worst) worst = off;
    }
  }
  out.numbers.decoders = { sameSize: raster.width === width && raster.height === height, samples: pillow.data.length, differing, worst };
  const handed = W.fromBytes('modified.jpg', jpeg.slice());
  handed.pixels = async () => pillow;
  const same = await reversal('the pixels Node measured on', handed);
  out.numbers.C = same;
  check('this engine gives the bytes Node gave for the same pixels', same !== undefined && same.sha256 === pair.reversed, `${same?.sha256}; Node: ${pair.reversed}`);
  if (out.numbers.decoders.sameSize && differing === 0) {
    check('this engine decodes the JPEG to the pixels Pillow decodes, so A is the file Node gave too', firstHash === pair.reversed, firstHash);
  }

  // D. The picture before the edit, decoded by this engine: no edit found, nothing returned.
  const original = await ask(W.withPixels(W.fromBytes('original.jpg', await bytesOf('/pair/original.jpg')), view));
  const found = mine(original.result.unfilter);
  out.numbers.D = { seconds: original.seconds, still: original.stall, state: found?.state, condition: found?.condition, first: found?.evidence?.[0] };
  check('the picture before the edit: NO_DETERMINISTIC_OUTCOME, nothing returned, no edit named', original.result.unfilter.state === 'NO_DETERMINISTIC_OUTCOME' && found !== undefined && found.output === undefined && found.edits === undefined, JSON.stringify(out.numbers.D));
  check('the picture before the edit: the models ran (a face was judged)', /classifier/.test(found?.evidence?.[0] ?? ''), found?.evidence?.[0]);
  check('nothing was added to the page', document.body.children.length === 1 && document.querySelectorAll('canvas, img').length === 0);
  return out;
}

// ---------- the renderer's memory, read from the host (Linux) ----------

function renderers() {
  const all = [];
  let names = [];
  try {
    names = readdirSync('/proc');
  } catch {
    return [];
  }
  for (const name of names) {
    if (!/^\d+$/.test(name)) continue;
    try {
      const status = readFileSync(`/proc/${name}/status`, 'utf8');
      all.push({
        pid: Number(name),
        parent: Number(/^PPid:\s+(\d+)/m.exec(status)?.[1]),
        command: readFileSync(`/proc/${name}/cmdline`, 'utf8'),
        peakMB: Math.round(Number(/^VmHWM:\s+(\d+) kB/m.exec(status)?.[1]) / 1024),
        nowMB: Math.round(Number(/^VmRSS:\s+(\d+) kB/m.exec(status)?.[1]) / 1024),
      });
    } catch {
      // the process ended while it was read
    }
  }
  const byPid = new Map(all.map((one) => [one.pid, one]));
  const ours = (one) => {
    for (let at = one, steps = 0; at && steps < 32; at = byPid.get(at.parent), steps += 1) if (at.pid === process.pid) return true;
    return false;
  };
  return all.filter((one) => one.command.includes('--type=renderer') && ours(one)).map(({ pid, peakMB, nowMB }) => ({ pid, peakMB, nowMB }));
}

// ---------- the run ----------

let failed = 0;
let count = 0;
const report = (results) => {
  for (const result of results) {
    count += 1;
    if (!result.held) failed += 1;
    console.log(`  ${result.held ? 'ok  ' : 'FAIL'} ${result.what}${result.held || !result.detail ? '' : `: ${result.detail}`}`);
  }
};
const browser = await engine.launch();
try {
  console.log(`engine: ${browser.browserType().name()} ${browser.version()}`);
  console.log(`policy of web/index.html today: ${shipped}`);
  console.log(`policy W8 needs:                ${needed}`);
  console.log(`web/index.html carries the policy W8 needs: ${shipped === needed ? 'yes' : 'no'}`);

  const open = async (path) => {
    const page = await browser.newPage();
    const complaints = [];
    const requests = [];
    page.on('console', (message) => {
      if (message.type() === 'error') complaints.push(message.text());
    });
    page.on('pageerror', (error) => complaints.push(String(error)));
    page.on('request', (request) => requests.push(request.url()));
    await page.goto(`${origin}${path}`);
    return { page, complaints, requests };
  };

  // The two refusing policies first: each must be answered, in words, without a model.
  for (const stage of ['no-compile', 'no-fetch']) {
    const { page, complaints } = await open(`/${stage}`);
    const got = await page.evaluate(inPage, { stage, pair: PAIR });
    console.log(`page /${stage} (${POLICIES[`/${stage}`]})`);
    report(got.checks);
    console.log(`  condition: ${got.numbers.finding?.condition}`);
    console.log(`  requirement: ${got.numbers.finding?.requirement}`);
    if (complaints.length > 0) console.log(`  the engine's own words: ${complaints.join(' | ').slice(0, 600)}`);
    await page.close();
  }

  // The policy W8 needs.
  const { page, complaints, requests } = await open('/');
  console.log(`page / (${needed})`);
  const first = await page.evaluate(inPage, { stage: 'first', pair: PAIR });
  report(first.checks);
  const afterFirst = renderers();
  const rest = await page.evaluate(inPage, { stage: 'rest', pair: PAIR });
  report(rest.checks);
  const afterAll = renderers();
  const elsewhere = requests.filter((url) => !url.startsWith(`${origin}/`));
  report([
    { what: 'the console stayed free of errors', held: complaints.length === 0, detail: complaints.join(' | ') },
    { what: 'every request of the page went to the page\'s own address', held: elsewhere.length === 0, detail: elsewhere.join(' ') },
  ]);
  const paths = [...new Set(requests.map((url) => url.slice(origin.length)))];
  console.log(`  asked of the server by this page: ${paths.join(' ')}`);
  console.log(JSON.stringify({ first: first.numbers, rest: rest.numbers, rendererAfterFirstProbe: afterFirst, rendererAtTheEnd: afterAll }, null, 1));
  await page.close();
} finally {
  await browser.close();
  await new Promise((done) => server.close(done));
}
console.log(`${count} checks, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
