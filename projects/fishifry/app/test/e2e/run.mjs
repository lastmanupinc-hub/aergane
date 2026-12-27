// The end-to-end run: the built page in a headless browser, fed the fixed files of fixtures.ts through its real
// file inputs, at a phone-sized viewport and at a desktop one.
//
//   node test/e2e/run.mjs --playwright ~/toolchains/playwright [--dist dist] [--shots DIR] [--demo DIR]
//
// It builds nothing: it serves the files of --dist (default: app/dist) as they are when it starts, from memory, on
// a local port. Playwright is not a dependency of the app; the folder that holds its node_modules is given by
// --playwright or by FISHIFRY_PLAYWRIGHT. When that folder has a `browsers` folder and PLAYWRIGHT_BROWSERS_PATH
// is not set, the browsers are taken from there.
//
// Checked: the visible verdict for each operation and file, the status line, where the focus goes, the ways
// considered, the bytes of every returned original as downloaded, that nothing but the page's own origin was
// asked for anything (every other address is cut off once the page has loaded), that the content policy refuses
// inline script, code from text and every connection but to the page's own origin, and that the console stayed free
// of errors. When the build carries way W8's models (dist/w8/), the page reads them from its own origin and W8 runs.
// A reversal on the screen of the whole app: way W7 reverses a contrast edit in a picture built here (always); way
// W8 reverses the reshaped face of its authors' own picture when the build carries the models and the picture is on
// this machine (--pair DIR, FISHIFRY_W8_PAIR, or ~/toolchains/w8-assets/test; the picture is never in the home).
// --shots receives a picture of every step at both viewports; --demo receives the phone ones as web-*.png.
//
// Exit code 0 when every check held, 1 otherwise. No server and no browser is left running.

import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, open, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inflateSync } from 'node:zlib';
import {
  DNG_COLOUR, DNG_HEIGHT, DNG_WIDTH, EMBEDDED_ORIGINAL, EXPORT_EARLIER, EXPORT_EDITED, EXPORT_FOLDER, SINGLE, hugeMp4,
} from './fixtures.ts';
import { createHash } from 'node:crypto';
import { encodePng, pngText } from '../../src/core/png.ts';

const HERE = dirname(fileURLToPath(import.meta.url));

// ---------- arguments ----------

function argument(name) {
  const at = process.argv.indexOf(`--${name}`);
  return at >= 0 ? process.argv[at + 1] : undefined;
}

function home(path) {
  return path.startsWith('~/') ? join(homedir(), path.slice(2)) : path;
}

const distDir = resolve(home(argument('dist') ?? join(HERE, '..', '..', 'dist')));
const shotsDir = argument('shots') ? resolve(home(argument('shots'))) : undefined;
const demoDir = argument('demo') ? resolve(home(argument('demo'))) : undefined;
const pairDir = resolve(home(argument('pair') ?? process.env.FISHIFRY_W8_PAIR ?? '~/toolchains/w8-assets/test'));
const pairFile = join(pairDir, 'modified.jpg');
const playwrightDir = argument('playwright') ?? process.env.FISHIFRY_PLAYWRIGHT;
if (!playwrightDir) {
  console.error('Give the folder that holds Playwright: --playwright DIR, or FISHIFRY_PLAYWRIGHT=DIR.');
  process.exit(2);
}
const playwrightHome = resolve(home(playwrightDir));
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync(join(playwrightHome, 'browsers'))) {
  process.env.PLAYWRIGHT_BROWSERS_PATH = join(playwrightHome, 'browsers');
}
const playwrightEntry = createRequire(join(playwrightHome, 'package.json')).resolve('playwright');
const { chromium } = (await import(pathToFileURL(playwrightEntry).href)).default;

// ---------- checks ----------

let checks = 0;
const failures = [];
let where = 'setup';

function check(what, held, detail = '') {
  checks += 1;
  if (!held) {
    failures.push(`[${where}] ${what}${detail ? `: ${detail}` : ''}`);
    console.log(`  FAIL ${what}${detail ? `: ${detail}` : ''}`);
  }
}

function same(what, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  check(what, a === e, `got ${a}, expected ${e}`);
}

function sameBytes(what, actual, expected) {
  check(what, Buffer.compare(Buffer.from(actual), Buffer.from(expected)) === 0, `${actual.length} bytes, expected ${expected.length}`);
}

// ---------- what the page must show ----------

const WORDS = {
  DETERMINISTIC_COMPLIANCE: 'Returned',
  DETERMINISTIC_VIOLATION: 'Nothing earlier exists',
  NO_DETERMINISTIC_OUTCOME: 'Cannot be determined',
  INVALID_INPUT: 'Not a picture or video',
};
const ESTIMATE = 'Reversed (estimate)';
const C = 'DETERMINISTIC_COMPLIANCE';
const N = 'NO_DETERMINISTIC_OUTCOME';
const I = 'INVALID_INPUT';
const PARTITION = ['W1', 'W2', 'W3', 'W4', 'W5', 'W6', 'W7', 'W8', 'W9', 'W10'];
/** The ways for a received photo with no original in reach (F-0010): never closed; each stands where the build puts it. */
const RECEIVED = ['W7', 'W8', 'W9', 'W10'];

/** Per fixed file: the verdicts, the way that returns a file (if any), and where the ways with modules stand. */
const EXPECTED = {
  'plain.jpg': { shot: 'cannot-be-determined', mime: 'image/jpeg', unfilter: N, unAi: N, detail: /^picture, jpeg, /, standing: { W1: 'answered', W2: 'answered', W4: 'nothing-for-this-file', W6: 'nothing-for-this-file' } },
  'portrait.jpg': { shot: 'returned-embedded-original', mime: 'image/jpeg', unfilter: C, unAi: N, detail: /^picture, jpeg, /, returns: { way: 'W2', file: 'portrait.fishifry-W2.jpg' }, standing: { W1: 'answered', W2: 'answered', W4: 'nothing-for-this-file', W6: 'nothing-for-this-file' } },
  'shot.dng': { shot: 'returned-developed-sensor-data', mime: 'image/x-adobe-dng', unfilter: C, unAi: N, detail: /^picture, dng, /, returns: { way: 'W4', file: 'shot.fishifry-W4.png' }, standing: { W1: 'answered', W2: 'answered', W4: 'answered', W6: 'nothing-for-this-file' } },
  'clip.mp4': { shot: 'video-cannot-be-determined', mime: 'video/mp4', unfilter: N, unAi: N, detail: /^video, mp4, /, standing: { W1: 'answered', W2: 'answered', W4: 'closed', W6: 'nothing-for-this-file' } },
  'notes.txt': { shot: 'not-a-picture-or-video', mime: 'text/plain', unfilter: I, unAi: I, detail: /bytes$/, standing: { W1: 'not-asked', W2: 'not-asked', W4: 'not-asked', W6: 'not-asked' } },
};

/** The sRGB transfer function, written out here: what a 16-bit linear sample is as an 8-bit sRGB one. */
function srgb8(sample16) {
  const linear = sample16 / 65535;
  return Math.round((linear <= 0.0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - 0.055) * 255);
}

// ---------- a picture with a contrast edit, for way W7 ----------

const TONED_SIDE = 128;
const TONED_GAIN = 1.3;

/**
 * A raster with what a photograph's channels have (a smooth shade and fine variation on top, every level between the
 * darkest and the lightest used), by fixed integer arithmetic; and the same raster after an editor raised its
 * contrast by 1.3 about level 128, rounded and clipped. RGB, three samples a pixel.
 */
function tonedPair() {
  let state = 12345;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state >>> 16;
  };
  const before = new Uint8Array(TONED_SIDE * TONED_SIDE * 3);
  for (let y = 0; y < TONED_SIDE; y += 1) {
    for (let x = 0; x < TONED_SIDE; x += 1) {
      const shade = 24 + Math.floor((200 * (x + y)) / (2 * TONED_SIDE - 2));
      before.set([shade + (next() % 17) - 8, shade + (next() % 13) - 2, shade + (next() % 21) - 16], 3 * (y * TONED_SIDE + x));
    }
  }
  const edited = before.map((level) => Math.min(255, Math.max(0, Math.round(TONED_GAIN * (level - 128) + 128))));
  return { before, edited };
}

const TONED = tonedPair();
const TONED_PNG = encodePng(TONED_SIDE, TONED_SIDE, TONED.edited, { channels: 3 });

/** What a reversal shows, read from the Unfilter card as a person would find it. */
function readReversal(section, wayId) {
  return section.locator('section.verdict[data-operation="unfilter"]').evaluate((card, id) => {
    const text = (el) => (el ? el.textContent ?? '' : '');
    const block = card.querySelector(`:scope > .finding[data-way="${id}"]`);
    const figure = block?.querySelector('figure.reversal');
    const canvas = figure?.querySelector('canvas.preview');
    return {
      state: card.dataset.state,
      cardBasis: card.dataset.basis ?? null,
      words: text(card.querySelector(':scope > .state')),
      found: !!block,
      basis: block?.dataset.basis ?? null,
      labels: block ? [...block.querySelectorAll(':scope > .label')].map(text) : [],
      edits: block ? [...block.querySelectorAll('.edits > li')].map(text) : [],
      method: text(block?.querySelector('.method')),
      drawn: figure?.dataset.drawn ?? null,
      estimate: text(figure?.querySelector('.estimate')),
      caption: text(figure?.querySelector('figcaption')),
      canvas: canvas ? [canvas.width, canvas.height] : null,
      shownWidth: canvas ? canvas.getBoundingClientRect().right : 0,
      save: text(block?.querySelector('button.save')),
      saves: card.querySelectorAll('button.save').length,
    };
  }, wayId);
}

/**
 * One file that a way reverses, through the picker: the words, the edit, the method, the picture drawn, the saved
 * file's name and what the file says inside. Gives back the saved bytes.
 */
async function checkReversal(page, viewport, { name, mime, file, wayId, label, shot, wait }) {
  await page.locator('#picker').setInputFiles(file);
  const section = page.locator('#results > section.answer');
  await page.waitForFunction((wanted) => document.querySelector('#results[aria-busy="false"] > section.answer h2.name')?.textContent === wanted, name, { timeout: wait });
  await page.waitForFunction(() => !document.querySelector('figure.reversal[data-drawn="pending"]'), undefined, { timeout: wait });
  const shown = await readReversal(section, wayId);
  same(`${name}: Unfilter is answered, and worded as an estimate`, [shown.state, shown.cardBasis, shown.words], [C, 'reversal', ESTIMATE]);
  same(`${name}: the status line says estimate, never returned`, await page.locator('#status').innerText(), `Answer for ${name}. Unfilter: ${ESTIMATE.toLowerCase()}. Un-AI: ${WORDS[N].toLowerCase()}.`);
  same(`${name}: Un-AI cannot be determined`, await section.locator('section.verdict[data-operation="un-ai"]').getAttribute('data-state'), N);
  same(`${name}: way ${wayId} decides, as a reversal`, [shown.found, shown.basis], [true, 'reversal']);
  check(`${name}: the edits found and reversed are named, with where and what was measured`, shown.labels.includes('Edits found and reversed') && shown.edits.length > 0 && shown.edits.every((line) => /; where: .+; measured: .+/.test(line)), shown.edits.join(' | '));
  check(`${name}: the method is named`, shown.labels.includes('Method') && label.test(shown.method), shown.method);
  same(`${name}: the picture is drawn under the word estimate`, [shown.drawn, shown.estimate], ['yes', ESTIMATE]);
  check(`${name}: the screen says it is not the original and not proof of who is in the picture`, /not the original/.test(shown.caption) && /not proof of who/.test(shown.caption), shown.caption);
  check(`${name}: the picture fits the screen`, shown.canvas !== null && Math.max(...shown.canvas) <= 1024 && shown.shownWidth <= viewport.width, `${shown.canvas} drawn, right edge at ${shown.shownWidth}`);
  const saved = name.replace(/\.[^.]+$/, `.fishifry-${wayId}-reversed-estimate.png`);
  same(`${name}: one file offered, and the button calls it an estimate`, [shown.saves, shown.save.startsWith(`Save the estimate ${saved} (`)], [1, true]);
  check(`${name}: no sideways scrolling`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await shoot(page, viewport, shot, section);
  const download = await downloadFrom(page, section.locator(`section.verdict[data-operation="unfilter"] > .finding[data-way="${wayId}"] button.save`));
  same(`${name}: downloaded file name`, download.name, saved);
  const fields = Object.fromEntries(pngText(download.bytes).map((field) => [field.keyword, field.text]));
  same(`${name}: the saved file says who made it`, fields.Software, 'fishifry');
  const statement = fields.Description ?? '';
  check(`${name}: the saved file says inside that it is an estimate and not the original`, statement.startsWith('Reversed (estimate) by fishifry. This is not the original.'), statement.slice(0, 80));
  check(`${name}: the saved file names the method the screen names`, statement.includes(`Method: ${shown.method}.`), statement);
  check(`${name}: the saved file names every edit the screen names`, shown.edits.every((line, i) => statement.includes(`${i + 1}. ${line}`)), statement);
  same(`${name}: the ways considered: ${wayId} answered`, await section.locator(`details.considered li[data-way="${wayId}"]`).getAttribute('data-standing'), 'answered');
  return { bytes: download.bytes, shown };
}

function unpng(png) {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const idat = [];
  let width = 0;
  let height = 0;
  let form = [];
  for (let at = 8; at + 12 <= png.length; ) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...png.subarray(at + 4, at + 8));
    if (type === 'IHDR') {
      width = view.getUint32(at + 8);
      height = view.getUint32(at + 12);
      form = [...png.subarray(at + 16, at + 21)];
    }
    if (type === 'IDAT') idat.push(png.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const rgb = [];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width * 3; x += 1) rgb.push(raw[y * (1 + width * 3) + 1 + x]);
  }
  return { width, height, form, rgb };
}

// ---------- the server: the files of dist, read once, served from memory ----------

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.mjs': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8' };

async function filesOf(dir, below = '') {
  const out = new Map();
  for (const entry of await readdir(join(dir, below), { withFileTypes: true })) {
    const path = below ? `${below}/${entry.name}` : entry.name;
    if (entry.isDirectory()) for (const [key, value] of await filesOf(dir, path)) out.set(key, value);
    else out.set(`/${path}`, await readFile(join(dir, path)));
  }
  return out;
}

const files = await filesOf(distDir);
if (!files.has('/index.html') || !files.has('/app.js')) {
  console.error(`${distDir} holds no built page (index.html and app.js). Build first: npm run build.`);
  process.exit(2);
}
/** Way W8's models and runtime, when the build carries them (build.mjs): the only other files the page may ask for. */
const W8_FILES = [...files.keys()].filter((path) => path.startsWith('/w8/')).sort();
const PAGE_FILES = ['/', '/app.js', '/style.css'];
/**
 * A build without the models, given a picture the engine decodes: way W8 asks for its runtime once, the app's own
 * files answer that it is not there (the browser logs that 404 as a console error), and W8's finding names the
 * missing file. That one address and that one console line are expected in such a build, and only there.
 */
const W8_ENTRY = '/w8/ort.wasm.min.mjs';
const BARE = W8_FILES.length === 0;
const besidesW8 = (path) => !W8_FILES.includes(path) && !(BARE && path === W8_ENTRY);
const served = [];
const server = createServer((request, response) => {
  const path = (request.url ?? '/').split('?')[0];
  const body = files.get(path === '/' ? '/index.html' : path);
  served.push(`${request.method} ${path} ${body ? 200 : 404}`);
  if (!body || request.method !== 'GET') {
    response.writeHead(body ? 405 : 404, { 'content-type': 'text/plain' });
    response.end('no');
    return;
  }
  const dot = path.lastIndexOf('.');
  response.writeHead(200, { 'content-type': TYPES[path === '/' ? '.html' : path.slice(dot)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
  response.end(body);
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const origin = `http://127.0.0.1:${server.address().port}`;

// ---------- one viewport ----------

/** The steps pictured for the demo: one per kind of answer, few enough to stay small. */
const DEMO = [
  'start', 'returned-embedded-original', 'returned-save', 'returned-developed-sensor-data', 'cannot-be-determined',
  'not-a-picture-or-video', 'export-pair', 'every-way-considered',
];

/**
 * A picture of the whole page into --shots. Into --demo, for the phone only: what the phone's screen shows with
 * `top` (the answer) scrolled to its upper edge, as a person reading it would have it.
 */
async function shoot(page, viewport, name, top) {
  if (shotsDir) await writeFile(join(shotsDir, `${viewport.name}-${name}.png`), await page.screenshot({ fullPage: true, type: 'png' }));
  if (demoDir && viewport.demo && DEMO.includes(name)) {
    const back = await page.evaluate(() => window.scrollY);
    if (top) await top.evaluate((node) => window.scrollTo(0, Math.max(0, node.getBoundingClientRect().top + window.scrollY - 12)));
    await writeFile(join(demoDir, `web-${name}.png`), await page.screenshot({ type: 'png' }));
    await page.evaluate((y) => window.scrollTo(0, y), back);
  }
}

async function downloadFrom(page, button) {
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
  const bytes = await readFile(await download.path());
  return { name: download.suggestedFilename(), bytes };
}

/** The answer on the screen, read from the page as a person would find it. */
function readAnswer(root) {
  return root.evaluate((node) => {
    const text = (el) => (el ? el.textContent ?? '' : '');
    const cards = [...node.querySelectorAll(':scope > section.verdict')].map((card) => ({
      operation: card.dataset.operation,
      state: card.dataset.state,
      title: text(card.querySelector('h3')),
      words: text(card.querySelector(':scope > .state')),
      code: text(card.querySelector(':scope > .state-code')),
      deciding: [...card.querySelectorAll(':scope > .finding')].map((block) => ({
        way: block.dataset.way,
        label: text(block.querySelector('.way')),
        condition: text(block.querySelector('.condition')),
        requirement: text(block.querySelector('.requirement')),
        settles: [...block.querySelectorAll('.label')].some((label) => label.textContent === 'What would settle it'),
        save: text(block.querySelector('button.save')),
      })),
      saves: card.querySelectorAll('button.save').length,
    }));
    const ways = [...node.querySelectorAll('details.considered li')].map((item) => ({
      way: item.dataset.way,
      standing: item.dataset.standing,
      line: text(item.querySelector('.way')),
      title: text(item.querySelector('.title')),
      why: text(item.querySelector('.why')),
      requirement: text(item.querySelector('.requirement')),
    }));
    return { cards, ways, summary: text(node.querySelector('details.considered > summary')) };
  });
}

function checkAnswer(name, answer, expected, w5) {
  same(`${name}: two verdicts, unfilter then un-AI`, answer.cards.map((card) => card.operation), ['unfilter', 'un-ai']);
  for (const [card, state] of [[answer.cards[0], expected.unfilter], [answer.cards[1], expected.unAi]]) {
    if (!card) continue;
    const title = card.operation === 'unfilter' ? 'Unfilter' : 'Un-AI';
    same(`${name}: ${title} state`, card.state, state);
    same(`${name}: ${title} heading`, card.title, title);
    same(`${name}: ${title} words`, card.words, WORDS[state]);
    same(`${name}: ${title} state name shown`, card.code, state);
    check(`${name}: ${title} shows what decides it`, card.deciding.length > 0);
    for (const block of card.deciding) {
      check(`${name}: ${title} finding says who speaks`, block.way === 'gate' ? block.label === 'fishifry' : block.label.startsWith(`Way ${block.way}`), block.label);
      check(`${name}: ${title} finding has a condition in words`, block.condition.length > 20, block.condition);
      if (state === N || state === I) {
        check(`${name}: ${title}, ${block.way} says what would settle it`, block.settles && block.requirement.length > 20, block.requirement);
        check(`${name}: ${title}, ${block.way} offers nothing to save`, block.save === '');
      }
    }
    const returning = card.operation === 'unfilter' && expected.returns ? 1 : 0;
    same(`${name}: ${title} files offered`, card.saves, returning);
  }
  same(`${name}: every way of the partition is shown, in order`, answer.ways.map((way) => way.way).filter((way) => PARTITION.includes(way)), PARTITION);
  check(`${name}: the list says how many ways`, answer.summary === `Every way considered (${answer.ways.length})`, answer.summary);
  for (const way of answer.ways) {
    check(`${name}: ${way.way} has a title and a reason`, way.title.length > 0 && way.why.length > 0 && way.line.startsWith(`Way ${way.way}: `));
    if (way.standing === 'closed') check(`${name}: closed ${way.way} says what would open it`, way.requirement.length > 20);
    const fixed = expected.standing[way.way] ?? (way.way === 'W3' ? 'closed' : undefined);
    if (fixed) same(`${name}: ${way.way} stands`, way.standing, fixed);
    if (RECEIVED.includes(way.way)) {
      const allowed = expected.unfilter === I ? ['not-asked'] : ['not-in-this-build', 'answered', 'nothing-for-this-file'];
      check(`${name}: ${way.way} stands where the build puts it, never closed`, allowed.includes(way.standing), way.standing);
      if (way.standing === 'not-in-this-build') check(`${name}: ${way.way} says what the way would do`, way.why.length > 'This build of fishifry has no module for this way, so it was not asked.'.length + 20, way.why);
    }
    if (way.way === 'W5') {
      const allowed = expected.unfilter === I ? ['not-asked'] : ['not-in-this-build', 'answered', 'nothing-for-this-file'];
      check(`${name}: W5 stands where the build puts it`, allowed.includes(way.standing), way.standing);
      if (expected.unfilter !== I) w5.add(way.standing);
    }
  }
}

async function settled(page) {
  await page.waitForSelector('#results[aria-busy="false"]');
}

async function runViewport(browser, viewport, exportRoot, longVideo) {
  where = viewport.name;
  console.log(`${viewport.name} (${viewport.width}x${viewport.height})`);
  const before = checks;
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    deviceScaleFactor: viewport.scale,
    isMobile: viewport.mobile,
    hasTouch: viewport.mobile,
    acceptDownloads: true,
    serviceWorkers: 'block',
  });
  const asked = [];
  const trouble = [];
  context.on('request', (request) => asked.push(request.url()));
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  page.on('console', (message) => {
    if (BARE && message.type() === 'error' && message.location().url === `${origin}${W8_ENTRY}` && /404/.test(message.text())) return;
    if (message.type() === 'error' || message.type() === 'warning') trouble.push(`console ${message.type()}: ${message.text()}`);
  });
  page.on('pageerror', (error) => trouble.push(`page error: ${error.message}`));
  const w5 = new Set();

  try {
    const response = await page.goto(`${origin}/`, { waitUntil: 'load' });
    same('the page loads', response?.status(), 200);
    same('title', await page.title(), 'fishifry');
    same('one h1', await page.locator('h1').allTextContents(), ['fishifry']);
    const policy = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
    check('the content policy allows no inline script or style, no code from text, and no connection but to the app\'s own files', !!policy && !/'unsafe-inline'|'unsafe-eval'|'unsafe-hashes'|https?:|\*|blob:/.test(policy) && /default-src 'none'/.test(policy) && /script-src 'self' 'wasm-unsafe-eval';/.test(policy) && /connect-src 'self';/.test(policy), policy ?? 'none');
    if (W8_FILES.includes('/w8/LICENSES.txt')) {
      await page.locator('#licences > summary').click();
      await page.locator('#licences pre').filter({ hasText: 'Apache License' }).waitFor();
      check('the licences of the models in the build can be read on the screen', true);
      await page.locator('#licences > summary').click();
    } else {
      same('no models in this build: no licences line', await page.locator('#licences').count(), 0);
    }
    same('status line is a polite live region', await page.locator('#status').evaluate((node) => [node.getAttribute('role'), node.getAttribute('aria-live'), node.textContent]), ['status', 'polite', '']);
    same('no device: library and capture are not offered', [await page.locator('#library').isVisible(), await page.locator('#capture').isVisible()], [false, false]);
    same('the three choices are offered', await page.locator('.choices label.pick:visible').allTextContents(), ['Choose a picture or video', 'Choose a folder of your own export', 'Choose several files together']);
    same('each choice is a labelled file input reachable by keyboard', await page.locator('.choices input[type=file]').evaluateAll((inputs) => inputs.map((input) => [input.labels?.length ?? 0, input.tabIndex >= 0, getComputedStyle(input).display !== 'none'])), [[1, true, true], [1, true, true], [1, true, true]]);
    check('the stylesheet is applied', await page.locator('.pick').first().evaluate((node) => getComputedStyle(node).textAlign === 'center'));
    await shoot(page, viewport, 'start');

    // From here on nothing but the page's own origin can be reached (in the app that origin is the app's own
    // files): whatever the page answers, it answers from this device. Way W8 reads its models from there.
    await context.route((url) => /^(https?|wss?):$/.test(url.protocol) && url.origin !== origin, (route) => route.abort());

    // One file at a time, through the first file input.
    for (const [name, expected] of Object.entries(EXPECTED)) {
      await page.setInputFiles('#picker', { name, mimeType: expected.mime, buffer: Buffer.from(SINGLE[name]) });
      await page.waitForFunction((wanted) => document.querySelector('#results[aria-busy="false"] > section.answer h2.name')?.textContent === wanted, name);
      const section = page.locator('#results > section.answer');
      const answer = await readAnswer(section);
      checkAnswer(name, answer, expected, w5);
      check(`${name}: kind and size under the name`, expected.detail.test(await section.locator('.file .detail').innerText()), await section.locator('.file .detail').innerText());
      const part = (state) => WORDS[state].toLowerCase();
      same(`${name}: the status line speaks the answer`, await page.locator('#status').innerText(), `Answer for ${name}. Unfilter: ${part(expected.unfilter)}. Un-AI: ${part(expected.unAi)}.`);
      same(`${name}: focus is on the answer's heading`, await page.evaluate(() => [document.activeElement?.tagName, document.activeElement?.textContent]), ['H2', name]);
      same(`${name}: headings in order`, await page.locator('h1, h2, h3').evaluateAll((nodes) => nodes.map((node) => node.tagName).join(' ')), 'H1 H2 H3 H3');
      check(`${name}: no sideways scrolling`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${await page.evaluate(() => document.documentElement.scrollWidth)} wide`);

      if (expected.returns) {
        const block = section.locator(`section.verdict[data-operation="unfilter"] > .finding[data-way="${expected.returns.way}"]`);
        const button = block.locator('button.save');
        check(`${name}: the save button names the file`, (await button.innerText()).startsWith(`Save ${expected.returns.file} (`), await button.innerText());
        const first = await downloadFrom(page, button);
        same(`${name}: downloaded file name`, first.name, expected.returns.file);
        if (expected.returns.way === 'W2') {
          sameBytes(`${name}: the download is the embedded original, byte for byte`, first.bytes, EMBEDDED_ORIGINAL);
          check(`${name}: the download is not the chosen file`, Buffer.compare(first.bytes, Buffer.from(SINGLE[name])) !== 0);
        } else {
          const picture = unpng(first.bytes);
          same(`${name}: the download is a PNG of the sensor's size, 8-bit RGB`, [picture.width, picture.height, picture.form], [DNG_WIDTH, DNG_HEIGHT, [8, 2, 0, 0, 0]]);
          same(`${name}: every pixel is the sensor's colour, developed`, picture.rgb, Array.from({ length: DNG_WIDTH * DNG_HEIGHT }, () => DNG_COLOUR.map(srgb8)).flat());
          viewport.developed = first.bytes;
        }
        const second = await downloadFrom(page, button);
        sameBytes(`${name}: saved twice, the same bytes`, second.bytes, first.bytes);
        same(`${name}: saving reports no failure`, await block.locator('.action .status').innerText(), '');
        if (expected.returns.way === 'W2') await shoot(page, viewport, 'returned-save', block.locator('.evidence'));
      }
      await shoot(page, viewport, expected.shot, section);
      await section.locator('details.considered > summary').click();
      if (name === 'plain.jpg') await shoot(page, viewport, 'every-way-considered', section.locator('details.considered'));
    }

    // An empty file, and then a readable one: a new choice replaces the answer on the screen.
    await page.setInputFiles('#picker', { name: 'empty.jpg', mimeType: 'image/jpeg', buffer: Buffer.alloc(0) });
    await page.waitForFunction(() => document.querySelector('#results[aria-busy="false"] h2.name')?.textContent === 'empty.jpg');
    same('empty.jpg: an empty file is not a picture or video, whatever its name', await page.locator('#results section.verdict').evaluateAll((cards) => cards.map((card) => card.dataset.state)), [I, I]);
    same('empty.jpg: one answer on the screen', await page.locator('#results > *').count(), 1);

    // A video of 3 GiB, chosen from the disk: answered from a few ranges, with the page's memory far below its size.
    await page.setInputFiles('#picker', longVideo.path);
    await page.waitForFunction(() => document.querySelector('#results[aria-busy="false"] h2.name')?.textContent === 'long.mp4');
    same('long.mp4: both verdicts', await page.locator('#results section.verdict').evaluateAll((cards) => cards.map((card) => card.dataset.state)), [N, N]);
    same('long.mp4: kind and size under the name', await page.locator('#results .file .detail').innerText(), `video, mp4, ${(longVideo.size / (1024 * 1024)).toFixed(1)} MB`);
    check('long.mp4: the movie box at the far end was read', (await page.locator('#results .evidence').allInnerTexts()).join('\n').includes('movie tracks: 1 (vide x1)'));
    const heap = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? -1);
    check('long.mp4: the page holds less than 64 MiB of script memory after answering', heap >= 0 && heap < 64 * 1024 * 1024, `${heap} bytes`);

    // An export folder, through the folder input.
    await page.setInputFiles('#folder', exportRoot);
    await page.waitForSelector('#results[aria-busy="false"] p.tally');
    const paths = Object.keys(EXPORT_FOLDER).sort();
    const rows = page.locator('#results details.row');
    same('folder: one row per file, in path order', await rows.evaluateAll((nodes) => nodes.map((node) => node.dataset.path)), paths);
    const chips = await rows.evaluateAll((nodes) => Object.fromEntries(nodes.map((node) => [node.dataset.path, [...node.querySelectorAll('.chip')].map((chip) => `${chip.dataset.operation} ${chip.dataset.state} ${chip.textContent}`)])));
    for (const path of paths) {
      const media = /\.jpg$/.test(path);
      const state = media ? N : I;
      same(`folder: ${path}`, chips[path], [`unfilter ${state} Unfilter: ${WORDS[state]}`, `un-ai ${state} Un-AI: ${WORDS[state]}`]);
    }
    const tallyWords = `${paths.length} files answered. Unfilter: 4 cannot be determined, 2 not a picture or video. Un-AI: 4 cannot be determined, 2 not a picture or video.`;
    same('folder: the tally', await page.locator('#results p.tally').innerText(), tallyWords);
    same('folder: the status line speaks the tally', await page.locator('#status').innerText(), tallyWords);
    same('folder: heading, and the focus on it', await page.evaluate(() => [document.activeElement?.tagName, document.activeElement?.textContent]), ['H2', `${paths.length} files chosen together`]);
    same('folder: the run is over (no bar, no stop button)', await page.locator('#results progress, #results button.stop').count(), 0);
    await shoot(page, viewport, 'export-folder', page.locator('#results > section.set'));

    // The edited file of the pair, opened: W6 describes the pair and returns nothing.
    const edited = page.locator(`#results details.row[data-path="${EXPORT_EDITED}"]`);
    await edited.locator(':scope > summary').click();
    await edited.locator('.row-body section.answer').waitFor();
    const pair = await readAnswer(edited.locator('.row-body section.answer'));
    same('pair: both verdicts cannot be determined', pair.cards.map((card) => card.state), [N, N]);
    for (const card of pair.cards) {
      const w6 = card.deciding.find((block) => block.way === 'W6');
      check(`pair: way W6 is among what decides ${card.operation}`, !!w6);
      check(`pair: W6 names the file beside it (${card.operation})`, !!w6 && w6.condition.includes('"IMG_0001.jpg"') && w6.label === 'Way W6: own export', w6?.condition);
      check(`pair: W6 names what is missing and who holds it (${card.operation})`, !!w6 && /Google holds that/.test(w6.requirement), w6?.requirement);
      same(`pair: nothing is offered to save (${card.operation})`, card.saves, 0);
    }
    same('pair: W6 stands as answered', pair.ways.find((way) => way.way === 'W6')?.standing, 'answered');
    same('pair: every way of the partition is shown', pair.ways.map((way) => way.way).filter((way) => PARTITION.includes(way)), PARTITION);
    await shoot(page, viewport, 'export-pair', edited);
    const earlier = page.locator(`#results details.row[data-path="${EXPORT_EARLIER}"]`);
    await earlier.locator(':scope > summary').click();
    await earlier.locator('.row-body section.answer').waitFor();
    check('pair: the earlier file is described as the one before the edit', (await earlier.locator('.finding[data-way="W6"] .condition').first().innerText()).includes('as it was before the edit'));
    await edited.locator(':scope > summary').click();
    const dropped = await page.waitForFunction((row) => row.querySelector('.row-body')?.childElementCount === 0, await edited.elementHandle()).then(() => true, () => false);
    check('pair: a closed row drops its answer', dropped);

    // Several files together, through the third input; the returned original is saved from an opened row.
    const several = ['portrait.jpg', 'notes.txt', 'plain.jpg'];
    await page.setInputFiles('#several', several.map((name) => ({ name, mimeType: EXPECTED[name].mime, buffer: Buffer.from(SINGLE[name]) })));
    await page.waitForSelector('#results[aria-busy="false"] p.tally');
    same('several: one row per file, in name order', await page.locator('#results details.row').evaluateAll((nodes) => nodes.map((node) => node.dataset.path)), [...several].sort());
    same('several: the tally', await page.locator('#results p.tally').innerText(), '3 files answered. Unfilter: 1 returned, 1 cannot be determined, 1 not a picture or video. Un-AI: 2 cannot be determined, 1 not a picture or video.');
    const portrait = page.locator('#results details.row[data-path="portrait.jpg"]');
    same('several: the row of the file with an embedded original', await portrait.locator('.chip').allTextContents(), ['Unfilter: Returned', 'Un-AI: Cannot be determined']);
    await portrait.locator(':scope > summary').click();
    const fromRow = await downloadFrom(page, portrait.locator('.row-body button.save'));
    same('several: downloaded file name', fromRow.name, 'portrait.fishifry-W2.jpg');
    sameBytes('several: the download is the embedded original, byte for byte', fromRow.bytes, EMBEDDED_ORIGINAL);
    check('several: no sideways scrolling', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await shoot(page, viewport, 'several-files', page.locator('#results > section.set'));

    // Choosing nothing says so and leaves no answer behind.
    await page.setInputFiles('#several', []);
    await page.locator('#several').dispatchEvent('change');
    await page.waitForFunction(() => document.getElementById('status')?.textContent === 'No files were chosen.');
    same('nothing chosen: the screen is empty and at rest', [await page.locator('#results > *').count(), await page.locator('#results').getAttribute('aria-busy')], [0, 'false']);

    // A reversal on the screen of the whole app. Way W7: a picture whose contrast an editor raised, sent without loss.
    {
      const toned = await checkReversal(page, viewport, { name: 'toned.png', mime: 'image/png', file: { name: 'toned.png', mimeType: 'image/png', buffer: Buffer.from(TONED_PNG) }, wayId: 'W7', label: /^W7 fixed mathematics \S+$/, shot: 'reversed-estimate-contrast', wait: 120_000 });
      const picture = unpng(toned.bytes);
      same('toned.png: the estimate has the size of the picture sent, 8-bit RGB', [picture.width, picture.height, picture.form], [TONED_SIDE, TONED_SIDE, [8, 2, 0, 0, 0]]);
      let clipped = 0;
      let wrong = 0;
      let moved = 0;
      for (let i = 0; i < TONED.before.length; i += 1) {
        if (TONED.edited[i] === 0 || TONED.edited[i] === 255) clipped += 1;
        else if (picture.rgb[i] !== TONED.before[i]) wrong += 1;
        if (picture.rgb[i] !== TONED.edited[i]) moved += 1;
      }
      same('toned.png: every sample the edit did not clip is the sample before the edit', wrong, 0);
      check('toned.png: the estimate is not the file sent', moved > TONED.before.length / 2, `${moved} of ${TONED.before.length} samples differ, ${clipped} were clipped by the edit`);
      check('toned.png: the edit is named as a contrast stretch of about 1.3', toned.shown.edits.some((line) => /1\.3/.test(line)), toned.shown.edits.join(' | '));
      viewport.toned = toned.bytes;
      // Beside W7's estimate, W8 has its own finding for this picture; in a build without the models it names the missing file.
      if (BARE) {
        const considered = await page.locator('#results > section.answer details.considered li[data-way="W8"]').getAttribute('data-standing');
        same('toned.png, no models in this build: way W8 still answers for itself', considered, 'answered');
      }
    }

    // Way W8, when the build carries its models and the authors' own edited picture is on this machine: the
    // reshaped face is found and reversed on the page, from the JPEG as the engine decodes it.
    if (W8_FILES.length > 0 && existsSync(pairFile)) {
      const started = Date.now();
      const face = await checkReversal(page, viewport, { name: 'modified.jpg', mime: 'image/jpeg', file: pairFile, wayId: 'W8', label: /, weights SHA-256 [0-9a-f]{64}$/, shot: 'reversed-estimate-face', wait: 300_000 });
      viewport.face = face.bytes;
      viewport.faceSeconds = (Date.now() - started) / 1000;
      for (const file of ['/w8/fal-global.onnx', '/w8/fal-local.onnx']) check(`way W8 read ${file}`, asked.includes(`${origin}${file}`));
    }

    // Way W8 in the page, with the models the build carries: a picture the engine decodes and that holds no face.
    // The runtime is imported and the face detector run from the app's own files, under the page's content policy;
    // with no face there is no edit to name, so nothing is returned and the picture is not "improved".
    if (W8_FILES.length > 0) {
      const side = 96;
      const samples = new Uint8Array(side * side * 3);
      for (let y = 0; y < side; y += 1) {
        for (let x = 0; x < side; x += 1) samples.set([(x * 7 + y * 13) % 256, (x * 11 + y * 5 + 40) % 256, (x * 3 + y * 17 + 90) % 256], 3 * (y * side + x));
      }
      await page.locator('#picker').setInputFiles({ name: 'scene.png', mimeType: 'image/png', buffer: Buffer.from(encodePng(side, side, samples, { channels: 3 })) });
      const section = page.locator('#results > section.answer');
      await section.locator('h2', { hasText: 'scene.png' }).waitFor({ timeout: 120_000 });
      const answer = await readAnswer(section);
      same('scene.png: Unfilter state', answer.cards[0]?.state, N);
      same('scene.png: Un-AI state', answer.cards[1]?.state, N);
      const spoken = (answer.cards[0]?.deciding ?? []).find((block) => block.way === 'W8');
      check('scene.png: way W8 looked at the picture and says it found no face', !!spoken && /face/i.test(spoken.condition) && !/does not carry|could not be loaded|SHA-256/.test(spoken.condition), spoken ? spoken.condition : 'W8 has no finding under Unfilter');
      check('scene.png: way W8 offers nothing to save', !!spoken && spoken.save === '');
      same('scene.png: way W8 stands as answered', answer.ways.find((way) => way.way === 'W8')?.standing, 'answered');
      await shoot(page, viewport, 'learned-reversal-no-face');
    }

    // The content policy is in force, shown on the running page: inline script does not run, an inline style
    // is not applied, code is not made from text, and no connection is made but to this origin. (The refusals are logged by the
    // browser as console errors; they are expected here and here only.)
    const quiet = trouble.length;
    const refused = await page.evaluate(async (own) => {
      const seen = [];
      document.addEventListener('securitypolicyviolation', (event) => seen.push(event.effectiveDirective));
      const script = document.createElement('script');
      script.textContent = 'window.__inlineRan = true';
      document.head.appendChild(script);
      const styled = document.createElement('p');
      styled.setAttribute('style', 'position: fixed');
      document.body.appendChild(styled);
      const position = getComputedStyle(styled).position;
      styled.remove();
      const attempt = async (url) => fetch(url).then(() => 'answered', () => 'refused');
      const fetched = [await attempt(`${own}/style.css`), await attempt('https://example.com/')];
      // Asked from a task of the page's own, where the policy applies (the debugger's own evaluation is exempt).
      const evaluated = await new Promise((done) => {
        setTimeout(() => {
          try {
            done(String(new Function('return "ran"')()));
          } catch {
            done('refused');
          }
        }, 0);
      });
      await new Promise((done) => setTimeout(done, 50));
      return { inlineRan: window.__inlineRan === true, position, fetched, evaluated, seen: [...new Set(seen)].sort() };
    }, origin);
    same('policy: inline script does not run', refused.inlineRan, false);
    same('policy: an inline style is not applied', refused.position, 'static');
    same('policy: a connection to the page\'s own origin only', refused.fetched, ['answered', 'refused']);
    same('policy: no code from text', refused.evaluated, 'refused');
    same('policy: the refusals the browser reported', refused.seen, ['connect-src', 'script-src', 'script-src-elem', 'style-src-attr']);
    trouble.length = quiet;

    const foreign = asked.filter((url) => !url.startsWith(`${origin}/`) && !url.startsWith(`blob:${origin}/`) && !url.startsWith('data:'));
    same('no request left the page\'s own origin', foreign, []);
    const own = [...new Set(asked.filter((url) => url.startsWith(`${origin}/`)).map((url) => url.slice(origin.length)))].sort();
    same('what the page asked its own origin for, besides way W8\'s files', own.filter(besidesW8), PAGE_FILES);
    if (BARE) check('no models in this build: way W8 asked the app\'s own files for its runtime and nothing else', own.includes(W8_ENTRY) && own.filter((path) => path.startsWith('/w8/')).length === 1, own.join(' '));
    // With the models in the build, W8 really ran: its runtime and the face detector were read from the app's own files.
    if (W8_FILES.length > 0) for (const file of ['/w8/ort.wasm.min.mjs', '/w8/ort-wasm-simd-threaded.wasm', '/w8/yunet.onnx']) check(`way W8 read ${file}`, own.includes(file), own.join(' '));
    same('console errors, warnings and page errors', trouble, []);
  } catch (error) {
    check('the run went through', false, error instanceof Error ? error.message.split('\n')[0] : String(error));
    await shoot(page, viewport, 'failure').catch(() => undefined);
  } finally {
    await context.close();
  }
  console.log(`  ${checks - before} checks; W5 stands as: ${[...w5].join(', ') || 'not seen'}`);
}

// ---------- the run ----------

const VIEWPORTS = [
  { name: 'phone', width: 390, height: 844, scale: 1, mobile: true, demo: true },
  { name: 'desktop', width: 1280, height: 800, scale: 1, mobile: false, demo: false },
];

let browser;
let scratch;
try {
  for (const dir of [shotsDir, demoDir]) if (dir) await mkdir(dir, { recursive: true });
  scratch = await mkdtemp(join(tmpdir(), 'fishifry-e2e-'));
  for (const [path, bytes] of Object.entries(EXPORT_FOLDER)) {
    await mkdir(dirname(join(scratch, path)), { recursive: true });
    await writeFile(join(scratch, path), bytes);
  }
  const exportRoot = join(scratch, Object.keys(EXPORT_FOLDER)[0].split('/')[0]);

  // The long video as a sparse file: its first and last bytes are written, the 3 GiB between them take no disk.
  const virtual = hugeMp4(3 * 2 ** 30);
  const longVideo = { path: join(scratch, 'long.mp4'), size: virtual.size };
  const handle = await open(longVideo.path, 'w');
  await handle.write(await virtual.read(0, 4096), 0, 4096, 0);
  await handle.write(await virtual.read(virtual.size - 4096, 4096), 0, 4096, virtual.size - 4096);
  await handle.close();

  browser = await chromium.launch({ headless: true });
  for (const viewport of VIEWPORTS) await runViewport(browser, viewport, exportRoot, longVideo);

  where = 'both';
  if (VIEWPORTS[0].toned && VIEWPORTS[1].toned) sameBytes('way W7\'s estimate is the same bytes at both viewports', VIEWPORTS[0].toned, VIEWPORTS[1].toned);
  if (VIEWPORTS[0].face && VIEWPORTS[1].face) {
    sameBytes('way W8\'s estimate is the same bytes at both viewports', VIEWPORTS[0].face, VIEWPORTS[1].face);
    console.log(`way W8 on ${pairFile}: ${VIEWPORTS[0].face.length} bytes, SHA-256 ${createHash('sha256').update(VIEWPORTS[0].face).digest('hex')}; ${VIEWPORTS.map((v) => `${v.name} ${v.faceSeconds.toFixed(1)} s`).join(', ')}`);
  } else {
    console.log(W8_FILES.length === 0 ? 'way W8: no models in this build; its reversal was not run' : `way W8: ${pairFile} is not on this machine; its reversal was not run`);
  }
  if (VIEWPORTS[0].developed && VIEWPORTS[1].developed) {
    sameBytes('the developed picture is the same bytes at both viewports', VIEWPORTS[0].developed, VIEWPORTS[1].developed);
  }
  same('what the server was asked for, in all, besides way W8\'s files', [...new Set(served)].filter((line) => !W8_FILES.some((path) => line === `GET ${path} 200`) && !(BARE && line === `GET ${W8_ENTRY} 404`)).sort(), ['GET / 200', 'GET /app.js 200', 'GET /style.css 200']);
} catch (error) {
  where = 'run';
  check('the run started', false, error instanceof Error ? error.message : String(error));
} finally {
  if (browser) await browser.close().catch(() => undefined);
  await new Promise((done) => server.close(done));
  server.closeAllConnections?.();
  if (scratch) await rm(scratch, { recursive: true, force: true });
}

console.log(`\nend to end: ${checks} checks at ${VIEWPORTS.length} viewports, ${failures.length} failed`);
for (const failure of failures) console.log(`  ${failure}`);
process.exitCode = failures.length === 0 ? 0 : 1;
