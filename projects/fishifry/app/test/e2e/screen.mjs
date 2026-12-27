// A reversal on the screen, in a real engine: src/ui/render.ts, bundled as it is, on a page that carries the app's
// own content policy and style sheet, in a headless browser. No registered way has to make a reversal for this run:
// the findings come from fixed ways made here, through the real gate, built by the core's own `reversalOutput`.
// test/flow.test.ts checks the words; this run checks what only a screen can show: that an estimate is drawn, is
// marked as an estimate everywhere it appears, names its edits and its method, and is saved as the file that says so.
//
//   node test/e2e/screen.mjs --playwright ~/toolchains/playwright [--shots DIR]
//
// With --shots, a picture of the screen is written into DIR for each scenario and viewport, to be looked at.
//
// Playwright is not a dependency of the app (see run.mjs). Nothing is random: every picture is a fixed formula.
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
import { pngText } from '../../src/core/png.ts';
import { editLine, methodLine, reversalStatement } from '../../src/core/reversal.ts';
import { PLAIN_JPEG } from './fixtures.ts';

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
const shots = argument('shots') ? resolve(argument('shots')) : undefined;
const playwrightHome = resolve(given.startsWith('~/') ? join(homedir(), given.slice(2)) : given);
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync(join(playwrightHome, 'browsers'))) {
  process.env.PLAYWRIGHT_BROWSERS_PATH = join(playwrightHome, 'browsers');
}
const playwrightEntry = createRequire(join(playwrightHome, 'package.json')).resolve('playwright');
const { chromium } = (await import(pathToFileURL(playwrightEntry).href)).default;

// ---------- the page: the app's content policy and style sheet, and the screen's own code as the app bundles it ----------

const shell = await readFile(join(APP, 'web', 'index.html'), 'utf8');
const style = await readFile(join(APP, 'web', 'style.css'), 'utf8');
const policy = /<meta http-equiv="Content-Security-Policy"[^>]*>/.exec(shell)?.[0];
if (!policy) {
  console.error('web/index.html carries no content policy to run under.');
  process.exit(2);
}
const html =
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">` +
  `${policy}<title>screen</title><link rel="stylesheet" href="/style.css"></head>` +
  `<body><main><div id="results"></div></main><script src="/screen.js"></script></body></html>`;

const bundle = await build({
  stdin: {
    contents: [
      "export { gate } from './src/core/gate.ts';",
      "export { fromBytes } from './src/core/input.ts';",
      "export { reversalOutput } from './src/core/reversal.ts';",
      "export { fileSection, chip, PREVIEW_SIDE } from './src/ui/render.ts';",
      "export { announcement, summarise } from './src/ui/flow.ts';",
    ].join('\n'),
    resolveDir: APP,
    loader: 'ts',
  },
  bundle: true,
  format: 'iife',
  globalName: 'fishifryScreen',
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
  else if (request.url === '/screen.js') response.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' }).end(script);
  else if (request.url === '/style.css') response.writeHead(200, { 'content-type': 'text/css; charset=utf-8' }).end(style);
  else response.writeHead(404).end();
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const origin = `http://127.0.0.1:${server.address().port}`;

// ---------- the fixed findings ----------

const METHOD = { name: 'fixed-test-method', version: '1.0', weights: 'ab'.repeat(32) };
const EDITS = [
  { kind: 'skin smoothing', where: 'the face, rows 10 to 40', measure: 'high-frequency energy 0.12 of the surrounding skin' },
  { kind: 'warm colour cast', where: 'the whole picture', measure: 'grey-world gains R 1.18, G 1.00, B 0.84' },
];
const SIGNS = [{ kind: 'generated texture', where: 'the background, left third', measure: 'periodic peaks at 1/8 of the sampling rate' }];
const SIGNS_METHOD = { name: 'fixed-sign-method', version: '0.3' };

/**
 * Runs in the page: answers one fixed scenario through the real gate and puts the answer on the screen.
 * Returns what the page cannot be asked for through its elements.
 */
async function show({ scenario, jpeg, method, edits, signs, signsMethod }) {
  const { gate, fromBytes, reversalOutput, fileSection, chip, announcement, summarise } = globalThis.fishifryScreen;
  const picture = (width, height) => {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i += 1) {
      data[i * 4] = (i * 7) & 0xff;
      data[i * 4 + 1] = (i * 13 + 5) & 0xff;
      data[i * 4 + 2] = (i * 29 + 11) & 0xff;
      data[i * 4 + 3] = 255;
    }
    return { width, height, data };
  };
  const finding = (way, operation, state, extra) => ({
    way, operation, state, condition: `${way} fixed condition for ${operation}.`, evidence: [`${way} fixed evidence`], ...extra,
  });
  const reversal = (way, operation, raster) => finding(way, operation, 'DETERMINISTIC_COMPLIANCE', {
    basis: 'reversal', edits, method, output: reversalOutput(raster, method, edits),
  });
  const way = (id, findings) => ({ id, probe: async () => findings });
  const small = picture(48, 32);

  let ways;
  if (scenario === 'estimate') {
    ways = [way('W8', [
      reversal('W8', 'unfilter', small),
      finding('W8', 'un-ai', 'NO_DETERMINISTIC_OUTCOME', { edits: signs, method: signsMethod, requirement: 'A proof of generation: a record or a mark.' }),
    ])];
  } else if (scenario === 'beside-an-original') {
    ways = [
      way('W7', [reversal('W7', 'unfilter', small)]),
      way('W2', [finding('W2', 'unfilter', 'DETERMINISTIC_COMPLIANCE', { output: { bytes: Uint8Array.from(jpeg), mime: 'image/jpeg', note: 'The earlier file, as the file carries it.' } })]),
      way('W5', [finding('W5', 'un-ai', 'DETERMINISTIC_COMPLIANCE')]),
    ];
  } else if (scenario === 'large') {
    ways = [way('W8', [reversal('W8', 'unfilter', picture(2048, 1024))])];
  } else if (scenario === 'not-drawable') {
    // A file that states what it is, and whose picture data no engine can decode: every byte after the text fields
    // and the start of the picture data is set to 0xff.
    const output = reversalOutput(small, method, edits);
    const bytes = output.bytes.slice();
    const marker = [0x49, 0x44, 0x41, 0x54];
    let at = -1;
    for (let i = 0; i + 4 <= bytes.length && at < 0; i += 1) if (marker.every((byte, k) => bytes[i + k] === byte)) at = i;
    bytes.fill(0xff, at + 4);
    ways = [way('W8', [finding('W8', 'unfilter', 'DETERMINISTIC_COMPLIANCE', { basis: 'reversal', edits, method, output: { ...output, bytes } })])];
  } else {
    throw new Error(`no scenario ${scenario}`);
  }

  const result = await gate(fromBytes('sent photo.jpg', Uint8Array.from(jpeg)), ways);
  const section = fileSection(result, {}, undefined, true);
  const summary = summarise(0, 'sent photo.jpg', result);
  const chips = document.createElement('p');
  chips.id = 'chips';
  chips.append(chip('unfilter', summary), chip('un-ai', summary));
  document.getElementById('results').replaceChildren(section, chips);
  return { announcement: announcement(result), states: [result.unfilter.state, result.unAi.state], small: [...small.data] };
}

/** Runs in the page: what one verdict card shows. */
function card(operation) {
  const node = document.querySelector(`#results section.verdict[data-operation="${operation}"]`);
  const text = (element) => (element ? element.textContent : null);
  const labelBefore = (element) => {
    let at = element?.previousElementSibling ?? null;
    while (at && !at.classList.contains('label')) at = at.previousElementSibling;
    return text(at);
  };
  return {
    state: node.dataset.state,
    basis: node.dataset.basis ?? null,
    words: text(node.querySelector(':scope > .state')),
    borderStyle: getComputedStyle(node).borderLeftStyle,
    all: node.textContent,
    findings: [...node.querySelectorAll(':scope > .finding')].map((block) => ({
      way: block.dataset.way,
      basis: block.dataset.basis ?? null,
      heading: text(block.querySelector(':scope > .finding-state')),
      edits: [...block.querySelectorAll(':scope > .edits > li')].map(text),
      editsLabel: labelBefore(block.querySelector(':scope > .edits')),
      method: text(block.querySelector(':scope > .method')),
      methodLabel: labelBefore(block.querySelector(':scope > .method')),
      notes: [...block.querySelectorAll(':scope > .note')].map(text),
      save: text(block.querySelector(':scope > .action > button.save')),
      figure: (() => {
        const figure = block.querySelector(':scope > figure.reversal');
        if (!figure) return null;
        const canvas = figure.querySelector('canvas.preview');
        return {
          drawn: figure.dataset.drawn,
          estimate: text(figure.querySelector('.estimate')),
          caption: text(figure.querySelector('figcaption')),
          text: figure.textContent,
          canvas: canvas
            ? {
                width: canvas.width,
                height: canvas.height,
                role: canvas.getAttribute('role'),
                label: canvas.getAttribute('aria-label'),
                shownWidth: canvas.getBoundingClientRect().width,
                pixels: canvas.width * canvas.height <= 4096 ? [...canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data] : null,
              }
            : null,
        };
      })(),
    })),
  };
}

// ---------- the run ----------

let failed = 0;
let count = 0;
function check(what, held, detail = '') {
  count += 1;
  if (held !== true) {
    failed += 1;
    console.log(`  FAIL ${what}${detail === '' ? '' : `: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
  }
}
function same(what, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  check(what, a === e, `${a} is not ${e}`);
}

const ESTIMATE = 'Reversed (estimate)';
const VIEWPORTS = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'desktop', width: 1280, height: 800 },
];
const given_ = { jpeg: [...PLAIN_JPEG], method: METHOD, edits: EDITS, signs: SIGNS, signsMethod: SIGNS_METHOD };

const browser = await chromium.launch();
try {
  console.log(`engine: ${browser.browserType().name()} ${browser.version()}`);
  for (const viewport of VIEWPORTS) {
    const before = count;
    const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height }, acceptDownloads: true });
    const page = await context.newPage();
    const complaints = [];
    page.on('console', (message) => {
      if (message.type() === 'error') complaints.push(message.text());
    });
    page.on('pageerror', (error) => complaints.push(String(error)));
    await page.goto(`${origin}/`);
    const at = (what) => `${viewport.name}: ${what}`;
    const settled = () => page.waitForFunction(() => !document.querySelector('figure.reversal[data-drawn="pending"]'));
    const fits = async (what) => {
      if (shots) await page.screenshot({ path: join(shots, `${viewport.name}-${what.replace(/\W+/g, '-')}.png`), fullPage: true });
      const sizes = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
      check(at(`${what}: nothing is wider than the screen`), sizes[0] <= sizes[1], sizes);
    };

    // 1. An estimate alone: unfilter is a reversal; un-AI found signs it cannot prove.
    const shown = await page.evaluate(show, { scenario: 'estimate', ...given_ });
    await settled();
    same(at('estimate: the two states'), shown.states, ['DETERMINISTIC_COMPLIANCE', 'NO_DETERMINISTIC_OUTCOME']);
    same(at('estimate: the status line'), shown.announcement, 'Answer for sent photo.jpg. Unfilter: reversed (estimate). Un-AI: cannot be determined.');
    const unfilter = await page.evaluate(card, 'unfilter');
    same(at('estimate: the headline'), unfilter.words, ESTIMATE);
    same(at('estimate: the card is marked as a reversal'), [unfilter.state, unfilter.basis], ['DETERMINISTIC_COMPLIANCE', 'reversal']);
    same(at('estimate: the card is drawn apart from a returned original'), unfilter.borderStyle, 'dashed');
    check(at('estimate: the card nowhere says "Returned"'), !/\bReturned\b/.test(unfilter.all), unfilter.all);
    same(at('estimate: one finding decides'), unfilter.findings.length, 1);
    const block = unfilter.findings[0];
    same(at('estimate: the finding is marked as a reversal'), [block.way, block.basis], ['W8', 'reversal']);
    same(at('estimate: every edit is shown, with what, where and what was measured'), block.edits, EDITS.map(editLine));
    same(at('estimate: the edits are headed as found and reversed'), block.editsLabel, 'Edits found and reversed');
    same(at('estimate: the method is shown with the SHA-256 of its weights'), [block.methodLabel, block.method], ['Method', methodLine(METHOD)]);
    check(at('estimate: the picture is drawn'), block.figure?.drawn === 'yes', block.figure?.drawn);
    same(at('estimate: the picture is headed as an estimate'), block.figure?.estimate, ESTIMATE);
    check(at('estimate: under the picture: not the original'), /not the original/.test(block.figure?.caption ?? ''), block.figure?.caption);
    check(at('estimate: under the picture: not proof of who is in it'), /not proof of who is in the picture/.test(block.figure?.caption ?? ''), block.figure?.caption);
    same(at('estimate: the picture is shown at its own size'), [block.figure?.canvas?.width, block.figure?.canvas?.height], [48, 32]);
    same(at('estimate: the picture shown is the picture saved, sample for sample'), block.figure?.canvas?.pixels, shown.small);
    check(at('estimate: the picture is named for a screen reader as an estimate, not the original'),
      block.figure?.canvas?.role === 'img' && (block.figure?.canvas?.label ?? '').startsWith(ESTIMATE) && /Not the original/.test(block.figure?.canvas?.label ?? ''), block.figure?.canvas?.label);
    check(at('estimate: the note of the file calls it an estimate'), block.notes.some((note) => /estimate/.test(note) && /not the original/.test(note)), block.notes);
    check(at('estimate: the save button says it saves an estimate, under a name that says so'),
      /^Save the estimate sent_photo\.fishifry-W8-reversed-estimate\.png \(/.test(block.save ?? ''), block.save);
    same(at('estimate: the row of a set says the same words'), await page.locator('#chips .chip').allTextContents(), [`Unfilter: ${ESTIMATE}`, 'Un-AI: Cannot be determined']);
    same(at('estimate: the row of a set marks the estimate'), await page.locator('#chips .chip').evaluateAll((chips) => chips.map((chip) => chip.dataset.basis ?? null)), ['reversal', null]);
    await fits('estimate');

    // The file that is saved says inside what the screen says.
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('section.verdict[data-operation="unfilter"] button.save').click()]);
    same(at('estimate: the saved file is named as an estimate'), download.suggestedFilename(), 'sent_photo.fishifry-W8-reversed-estimate.png');
    const saved = new Uint8Array(await readFile(await download.path()));
    const fields = pngText(saved);
    same(at('estimate: the saved file says it was made by fishifry'), fields.find((field) => field.keyword === 'Software')?.text, 'fishifry');
    same(at('estimate: the saved file says it is an estimate, by which method, for which edits'), fields.find((field) => field.keyword === 'Description')?.text, reversalStatement(METHOD, EDITS));

    // Signs of an edit that could not be reversed, on a finding that settles nothing.
    const unAi = await page.evaluate(card, 'un-ai');
    same(at('signs: the headline'), [unAi.words, unAi.state, unAi.basis], ['Cannot be determined', 'NO_DETERMINISTIC_OUTCOME', null]);
    same(at('signs: what was found is shown'), unAi.findings[0]?.edits, SIGNS.map(editLine));
    same(at('signs: headed as found, not reversed'), unAi.findings[0]?.editsLabel, 'Found in the picture, not reversed');
    same(at('signs: the method is shown'), unAi.findings[0]?.method, methodLine(SIGNS_METHOD));
    same(at('signs: no picture and nothing to save'), [unAi.findings[0]?.figure, unAi.findings[0]?.save], [null, null]);
    check(at('signs: the card nowhere says "reversed" as done'), !/and reversed|Reversed \(estimate\)/.test(unAi.all), unAi.all);

    // 2. An estimate beside a returned original: the original leads, and each finding says which it is.
    await page.evaluate(show, { scenario: 'beside-an-original', ...given_ });
    await settled();
    const mixed = await page.evaluate(card, 'unfilter');
    same(at('beside an original: the headline is the original\'s'), [mixed.words, mixed.basis, mixed.borderStyle], ['Returned', 'original', 'solid']);
    same(at('beside an original: the original first, then the estimate'), mixed.findings.map((f) => [f.way, f.basis]), [['W2', 'original'], ['W7', 'reversal']]);
    same(at('beside an original: each finding says which it is'), mixed.findings.map((f) => f.heading), ['Returned', ESTIMATE]);
    same(at('beside an original: only the estimate has a picture marked as an estimate'), mixed.findings.map((f) => f.figure?.estimate ?? null), [null, ESTIMATE]);
    check(at('beside an original: the original is saved under its own name'), /^Save sent_photo\.fishifry-W2\.jpg \(/.test(mixed.findings[0]?.save ?? ''), mixed.findings[0]?.save);
    check(at('beside an original: the estimate is saved as an estimate'), /^Save the estimate sent_photo\.fishifry-W7-reversed-estimate\.png \(/.test(mixed.findings[1]?.save ?? ''), mixed.findings[1]?.save);
    const record = await page.evaluate(card, 'un-ai');
    same(at('a record: the headline'), [record.words, record.basis], ['Nothing to undo', 'record']);
    check(at('a record: the file chosen is its own original, and nothing else is returned'),
      record.findings[0]?.notes.some((note) => /its own original/.test(note) && /No other file is returned/.test(note)), record.findings[0]?.notes);
    same(at('a record: nothing to save, no picture'), [record.findings[0]?.save, record.findings[0]?.figure], [null, null]);
    same(at('beside an original: the row of a set'), await page.locator('#chips .chip').allTextContents(), ['Unfilter: Returned', 'Un-AI: Nothing to undo']);
    await fits('beside an original');

    // 3. A large estimate: shown scaled down, inside the screen; the file to save keeps every pixel.
    await page.evaluate(show, { scenario: 'large', ...given_ });
    await settled();
    const large = (await page.evaluate(card, 'unfilter')).findings[0];
    same(at('large: drawn'), large?.figure?.drawn, 'yes');
    same(at('large: shown no larger than 1024 on its longer side'), [large?.figure?.canvas?.width, large?.figure?.canvas?.height], [1024, 512]);
    check(at('large: the picture fits the screen'), (large?.figure?.canvas?.shownWidth ?? Infinity) <= viewport.width, large?.figure?.canvas?.shownWidth);
    check(at('large: the file to save is the whole picture'), /\((6|5)\.\d MB\)$/.test(large?.save ?? ''), large?.save);
    await fits('large');

    // 4. A reversal this engine cannot draw: the words stay, the picture is said to be missing, the file can be saved.
    await page.evaluate(show, { scenario: 'not-drawable', ...given_ });
    await settled();
    const blind = await page.evaluate(card, 'unfilter');
    same(at('not drawable: still an estimate'), [blind.words, blind.basis], [ESTIMATE, 'reversal']);
    same(at('not drawable: said so'), [blind.findings[0]?.figure?.drawn, blind.findings[0]?.figure?.canvas], ['no', null]);
    check(at('not drawable: the screen says the picture could not be shown and can still be saved'), /could not be shown here/.test(blind.findings[0]?.figure?.text ?? '') && /can still be saved/.test(blind.findings[0]?.figure?.text ?? ''), blind.findings[0]?.figure?.text);
    check(at('not drawable: the estimate words and the caption stay'), blind.findings[0]?.figure?.estimate === ESTIMATE && /not the original/.test(blind.findings[0]?.figure?.caption ?? ''));
    check(at('not drawable: the file can be saved'), /^Save the estimate /.test(blind.findings[0]?.save ?? ''), blind.findings[0]?.save);

    same(at('no picture address is used: the page holds no img'), await page.locator('img').count(), 0);
    check(at('the console stayed free of errors'), complaints.length === 0, complaints.join(' | '));
    await context.close();
    console.log(`viewport ${viewport.name} ${viewport.width}x${viewport.height}: ${count - before} checks`);
  }
  same('the server was asked for the page, the style sheet and the script, nothing else', [...new Set(asked.filter((url) => url !== '/favicon.ico'))].sort(), ['/', '/screen.js', '/style.css']);
} finally {
  await browser.close();
  await new Promise((done) => server.close(done));
}
console.log(`${count} checks, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
