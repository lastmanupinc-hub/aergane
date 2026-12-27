// What an answer looks like on the screen: the two verdicts with their findings, a reversal shown as an estimate
// with the edits it reversed and its method, what can be saved, and every way considered. These build elements and
// attach nothing to the page; main.ts places them. The words come from flow.ts.

import { consider, wayLabel } from '../core/considered.ts';
import type { Context, Standing } from '../core/considered.ts';
import { basisOf } from '../core/gate.ts';
import { outputName } from '../core/name.ts';
import type { Finding, GateResult, Operation, Output, PlatformBridge, State, Verdict } from '../core/types.ts';
import { messageOf } from '../platform/write.ts';
import { BASIS_WORDS, TITLES, basesOf, basisNote, findingWords, foundShown, headline, leadingBasis, summaryWords } from './flow.ts';
import type { Summary } from './flow.ts';
import { save, saveOnDevice } from './save.ts';

const STANDING_WORDS: Readonly<Record<Standing, string>> = {
  answered: 'answered',
  'nothing-for-this-file': 'nothing to say about this file',
  closed: 'closed',
  'not-in-this-build': 'not in this build',
  'not-asked': 'not asked',
};

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function bytesInWords(size: number): string {
  if (size < 1024) return `${size} bytes`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

// ---------- one answer ----------

/** A button that does one thing at a time and says so when it fails. */
export function actionButton(className: string, label: string, act: () => Promise<void>, failure: string): HTMLElement {
  const wrap = el('div', 'action');
  const button = el('button', className, label);
  button.type = 'button';
  const status = el('p', 'status');
  status.setAttribute('role', 'status');
  button.addEventListener('click', () => {
    status.textContent = '';
    button.disabled = true;
    act()
      .catch((error: unknown) => {
        status.textContent = `${failure}: ${messageOf(error)}`;
      })
      .finally(() => {
        button.disabled = false;
      });
  });
  wrap.appendChild(button);
  wrap.appendChild(status);
  return wrap;
}

/** The longer side of a reversal as the screen shows it, in pixels. The saved file keeps every pixel. */
export const PREVIEW_SIDE = 1024;

/**
 * Draws a reversal's own file on a canvas, scaled down to PREVIEW_SIDE when it is larger. The engine decodes the
 * bytes that would be saved, so what is shown is what is saved. No image address is used: the page's content
 * policy stays as it is.
 */
async function draw(canvas: HTMLCanvasElement, output: Output): Promise<void> {
  if (typeof createImageBitmap !== 'function') throw new Error('this engine draws no picture from bytes');
  const bitmap = await createImageBitmap(new Blob([output.bytes as BlobPart], { type: output.mime }));
  try {
    const scale = Math.min(1, PREVIEW_SIDE / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (context === null) throw new Error('this engine gives no canvas to draw on');
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  } finally {
    bitmap.close();
  }
}

/**
 * A reversal on the screen: the picture, under the words that it is an estimate. The words are the screen's own
 * and are there whether or not the picture could be drawn.
 */
function reversalFigure(finding: Finding, output: Output): HTMLElement {
  const figure = el('figure', 'reversal');
  figure.appendChild(el('p', 'estimate', BASIS_WORDS.reversal));
  const canvas = el('canvas', 'preview');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', `${BASIS_WORDS.reversal}: the picture computed from the file you chose. Not the original.`);
  figure.appendChild(canvas);
  const caption = el('figcaption', undefined, basisNote(finding));
  figure.appendChild(caption);
  figure.dataset.drawn = 'pending';
  draw(canvas, output).then(
    () => {
      figure.dataset.drawn = 'yes';
    },
    (error: unknown) => {
      figure.dataset.drawn = 'no';
      canvas.replaceWith(el('p', 'note', `The reversed picture could not be shown here (${messageOf(error)}). It can still be saved.`));
    },
  );
  return figure;
}

/** How a finding is headed: not at all, by its words alone, or by its operation, words and state. */
export type Heading = 'none' | 'words' | 'state';

export function findingBlock(finding: Finding, sourceName: string, bridge: PlatformBridge | undefined, heading: Heading): HTMLElement {
  const block = el('div', 'finding');
  block.dataset.way = finding.way;
  const basis = basisOf(finding);
  if (basis !== undefined) block.dataset.basis = basis;
  block.appendChild(el('p', 'way', wayLabel(finding.way)));
  if (heading === 'words') block.appendChild(el('p', 'finding-state', findingWords(finding)));
  if (heading === 'state') {
    block.appendChild(el('p', 'finding-state', `${TITLES[finding.operation]}: ${findingWords(finding)}`));
    block.appendChild(el('p', 'state-code', finding.state));
  }
  block.appendChild(el('p', 'condition', finding.condition));
  const found = foundShown(finding);
  if (found) {
    if (found.edits.length > 0) {
      block.appendChild(el('p', 'label', found.label));
      const list = el('ul', 'edits');
      for (const line of found.edits) list.appendChild(el('li', undefined, line));
      block.appendChild(list);
    }
    if (found.method !== undefined) {
      block.appendChild(el('p', 'label', 'Method'));
      block.appendChild(el('p', 'method', found.method));
    }
  }
  if (finding.evidence.length > 0) {
    block.appendChild(el('p', 'label', 'Evidence'));
    const list = el('ul', 'evidence');
    for (const line of finding.evidence) list.appendChild(el('li', undefined, line));
    block.appendChild(list);
  }
  if (finding.requirement) {
    block.appendChild(el('p', 'label', 'What would settle it'));
    block.appendChild(el('p', 'requirement', finding.requirement));
  }
  const output = finding.output;
  if (output) {
    const reversal = basis === 'reversal';
    if (reversal) block.appendChild(reversalFigure(finding, output));
    const fileName = outputName(sourceName, finding.way, output.mime, reversal);
    block.appendChild(el('p', 'note', output.note));
    const label = `${reversal ? 'Save the estimate' : 'Save'} ${fileName} (${bytesInWords(output.bytes.length)})`;
    block.appendChild(actionButton('save', label, () => save(output, fileName), 'Could not save'));
  }
  const held = finding.deviceOutput;
  if (held) {
    block.appendChild(el('p', 'note', held.note));
    if (bridge) {
      block.appendChild(
        actionButton('save', 'Save the original through this device', () => saveOnDevice(held, bridge), 'Could not save'),
      );
    } else {
      block.appendChild(el('p', 'note', 'This original is held by the device it was found on, and only that device can save it.'));
    }
  }
  if (basis === 'record') block.appendChild(el('p', 'note', basisNote(finding)));
  return block;
}

export function verdictCard(verdict: Verdict, sourceName: string, bridge: PlatformBridge | undefined): HTMLElement {
  const card = el('section', `verdict ${verdict.state}`);
  card.dataset.operation = verdict.operation;
  card.dataset.state = verdict.state;
  const basis = leadingBasis(verdict);
  if (basis !== undefined) card.dataset.basis = basis;
  card.appendChild(el('h3', undefined, TITLES[verdict.operation]));
  card.appendChild(el('p', 'state', headline(verdict)));
  card.appendChild(el('p', 'state-code', verdict.state));
  // When the findings that decide were reached in more than one way (an original and an estimate, say), each says
  // which it is, so an estimate never stands under the word "Returned" unmarked.
  const heading: Heading = basesOf(verdict).length > 1 ? 'words' : 'none';
  for (const finding of verdict.deciding) card.appendChild(findingBlock(finding, sourceName, bridge, heading));

  const others = verdict.findings.filter((finding) => !verdict.deciding.includes(finding));
  if (others.length > 0) {
    const more = el('details', 'more');
    more.appendChild(
      el('summary', undefined, `${others.length === 1 ? 'The other finding' : `The other ${others.length} findings`} for ${TITLES[verdict.operation].toLowerCase()}`),
    );
    for (const finding of others) more.appendChild(findingBlock(finding, sourceName, bridge, 'state'));
    card.appendChild(more);
  }
  return card;
}

function consideredBlock(result: GateResult, context: Context): HTMLElement {
  const ways = consider(result, context);
  const block = el('details', 'considered');
  block.appendChild(el('summary', undefined, `Every way considered (${ways.length})`));
  const list = el('ul', 'ways');
  for (const way of ways) {
    const item = el('li', `standing ${way.standing}`);
    item.dataset.way = way.way;
    item.dataset.standing = way.standing;
    item.appendChild(el('p', 'way', `Way ${way.way}: ${STANDING_WORDS[way.standing]}`));
    item.appendChild(el('p', 'title', way.title));
    item.appendChild(el('p', 'why', way.why));
    if (way.requirement) {
      item.appendChild(el('p', 'label', 'What would open it'));
      item.appendChild(el('p', 'requirement', way.requirement));
    }
    if (way.source) item.appendChild(el('p', 'source', way.source));
    list.appendChild(item);
  }
  block.appendChild(list);
  return block;
}

export function fileSection(result: GateResult, context: Context, bridge: PlatformBridge | undefined, heading: boolean): HTMLElement {
  const section = el('section', 'answer');
  if (heading) {
    const file = el('div', 'file');
    const name = el('h2', 'name', result.name);
    name.tabIndex = -1;
    file.appendChild(name);
    const container = result.container;
    file.appendChild(
      el('p', 'detail', container ? `${container.kind}, ${container.format}, ${bytesInWords(result.size)}` : bytesInWords(result.size)),
    );
    section.appendChild(file);
  }
  section.appendChild(verdictCard(result.unfilter, result.name, bridge));
  section.appendChild(verdictCard(result.unAi, result.name, bridge));
  section.appendChild(consideredBlock(result, context));
  return section;
}

// ---------- a set of files ----------

export function chip(operation: Operation, summary: Summary): HTMLElement {
  const state: State = operation === 'unfilter' ? summary.unfilter : summary.unAi;
  const node = el('span', `chip ${state}`, `${TITLES[operation]}: ${summaryWords(summary, operation)}`);
  node.dataset.operation = operation;
  node.dataset.state = state;
  const basis = operation === 'unfilter' ? summary.basis.unfilter : summary.basis.unAi;
  if (basis !== undefined) node.dataset.basis = basis;
  return node;
}
