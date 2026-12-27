// The one screen: choose a picture or video (one file, an export folder or several files, the photo library on
// iOS, the sensor on a device with the capture plugin), read the two verdicts, save any returned original.

import { Capacitor } from '@capacitor/core';
import { consider, wayLabel } from '../core/considered.ts';
import type { Context, Standing } from '../core/considered.ts';
import { gate } from '../core/gate.ts';
import { fromBlob } from '../core/input.ts';
import { outputName } from '../core/name.ts';
import type { Finding, GateResult, MediaInput, Operation, PlatformBridge, State, Verdict } from '../core/types.ts';
import { deviceFrom } from '../platform/bridge.ts';
import { webView, withPixels } from '../platform/pixels.ts';
import { messageOf } from '../platform/write.ts';
import { METHOD as W1_METHOD, pickFromLibrary, withNetwork } from '../ways/W1/index.ts';
import { captureStill } from '../ways/W4/index.ts';
import {
  STATE_WORDS, TITLES, announcement, headline, itemsOfSet, libraryFollowUp, rememberingPicks, returnsFile, runSet,
  summaryWords, tally, tallyWords, throughBridge,
} from './flow.ts';
import type { SetItem, Summary } from './flow.ts';
import { save, saveOnDevice } from './save.ts';

const STANDING_WORDS: Readonly<Record<Standing, string>> = {
  answered: 'answered',
  'nothing-for-this-file': 'nothing to say about this file',
  closed: 'closed',
  'not-in-this-build': 'not in this build',
  'not-asked': 'not asked',
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function bytesInWords(size: number): string {
  if (size < 1024) return `${size} bytes`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

// ---------- one answer ----------

/** A button that does one thing at a time and says so when it fails. */
function actionButton(className: string, label: string, act: () => Promise<void>, failure: string): HTMLElement {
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

function findingBlock(finding: Finding, sourceName: string, bridge: PlatformBridge | undefined, withState: boolean): HTMLElement {
  const block = el('div', 'finding');
  block.dataset.way = finding.way;
  block.appendChild(el('p', 'way', wayLabel(finding.way)));
  if (withState) {
    block.appendChild(el('p', 'finding-state', `${TITLES[finding.operation]}: ${STATE_WORDS[finding.state]}`));
    block.appendChild(el('p', 'state-code', finding.state));
  }
  block.appendChild(el('p', 'condition', finding.condition));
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
    const fileName = outputName(sourceName, finding.way, output.mime);
    block.appendChild(el('p', 'note', output.note));
    block.appendChild(
      actionButton('save', `Save ${fileName} (${bytesInWords(output.bytes.length)})`, () => save(output, fileName), 'Could not save'),
    );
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
  if (finding.state === 'DETERMINISTIC_COMPLIANCE' && !returnsFile(finding)) {
    block.appendChild(el('p', 'note', 'No other file is returned: the file you chose is the answer, as it is.'));
  }
  return block;
}

function verdictCard(verdict: Verdict, sourceName: string, bridge: PlatformBridge | undefined): HTMLElement {
  const card = el('section', `verdict ${verdict.state}`);
  card.dataset.operation = verdict.operation;
  card.dataset.state = verdict.state;
  card.appendChild(el('h3', undefined, TITLES[verdict.operation]));
  card.appendChild(el('p', 'state', headline(verdict)));
  card.appendChild(el('p', 'state-code', verdict.state));
  for (const finding of verdict.deciding) card.appendChild(findingBlock(finding, sourceName, bridge, false));

  const others = verdict.findings.filter((finding) => !verdict.deciding.includes(finding));
  if (others.length > 0) {
    const more = el('details', 'more');
    more.appendChild(
      el('summary', undefined, `${others.length === 1 ? 'The other finding' : `The other ${others.length} findings`} for ${TITLES[verdict.operation].toLowerCase()}`),
    );
    for (const finding of others) more.appendChild(findingBlock(finding, sourceName, bridge, true));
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

function fileSection(result: GateResult, context: Context, bridge: PlatformBridge | undefined, heading: boolean): HTMLElement {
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

function chip(operation: Operation, summary: Summary): HTMLElement {
  const state: State = operation === 'unfilter' ? summary.unfilter : summary.unAi;
  const node = el('span', `chip ${state}`, `${TITLES[operation]}: ${summaryWords(summary, operation)}`);
  node.dataset.operation = operation;
  node.dataset.state = state;
  return node;
}

// ---------- the screen ----------

function start(): void {
  const results = document.getElementById('results') as HTMLElement;
  const status = document.getElementById('status') as HTMLElement;
  const picker = document.getElementById('picker') as HTMLInputElement;
  const folder = document.getElementById('folder') as HTMLInputElement;
  const folderLabel = document.getElementById('folder-label') as HTMLElement;
  const several = document.getElementById('several') as HTMLInputElement;
  const libraryButton = document.getElementById('library') as HTMLButtonElement;
  const captureButton = document.getElementById('capture') as HTMLButtonElement;

  const device = deviceFrom(Capacitor);
  const bridge = device?.bridge;
  const base: Context = device ? { platform: device.platform } : {};
  /** What decodes a picture for the ways that measure pixels. Every input sent to the gate carries it. */
  const view = webView();

  /** Bumped by every new choice; a run that sees another number stops. */
  let generation = 0;
  /** Device copies to drop when the answer leaves the screen. */
  const held: (() => Promise<void>)[] = [];

  /** Starts a new choice: the answer on the screen goes, and with it the device copies it was read from. */
  function begin(message: string): number {
    generation += 1;
    results.replaceChildren();
    results.setAttribute('aria-busy', 'true');
    status.textContent = message;
    // Not waited for: a device that is slow to drop a copy must not hold up the next answer.
    for (const release of held.splice(0)) void release().catch(() => undefined);
    return generation;
  }

  /** The answer is on the screen: say so in the status line and put the focus on its heading. */
  function shown(words: string, section?: HTMLElement): void {
    results.setAttribute('aria-busy', 'false');
    status.textContent = words;
    const heading = section?.querySelector<HTMLElement>('h2');
    if (heading) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
  }

  function fail(mine: number, error: unknown): void {
    if (mine !== generation) return;
    results.setAttribute('aria-busy', 'false');
    status.textContent = `fishifry failed: ${messageOf(error)}`;
  }

  // One file.
  async function answerOne(file: File): Promise<void> {
    const mine = begin('Reading the file on this device.');
    try {
      const input = withPixels(fromBlob(file.name, file), view);
      if (bridge) input.platform = bridge;
      const result = await gate(input);
      if (mine !== generation) return;
      const section = fileSection(result, base, bridge, true);
      results.replaceChildren(section);
      shown(announcement(result), section);
    } catch (error) {
      fail(mine, error);
    }
  }

  // An export folder, or several files: one after another.
  async function answerSet(files: File[]): Promise<void> {
    const mine = begin('');
    if (files.length === 0) {
      shown('No files were chosen.');
      return;
    }
    const context: Context = { ...base, withExportSet: true };
    // A fresh input, and so a fresh decoding, each time a file is answered: no raster outlives its answer.
    const items = itemsOfSet(files, bridge).map((item): SetItem => ({ ...item, input: () => withPixels(item.input(), view) }));

    const head = el('section', 'set');
    head.appendChild(el('h2', 'name', `${items.length} ${items.length === 1 ? 'file' : 'files'} chosen together`));
    const progress = el('progress');
    progress.max = items.length;
    progress.value = 0;
    progress.setAttribute('aria-label', 'Files answered');
    head.appendChild(progress);
    // The count is shown beside the bar and not spoken file by file; the status line speaks the start and the end.
    const counted = el('p', 'counted', `Answered 0 of ${items.length}.`);
    head.appendChild(counted);
    status.textContent = `Reading ${items.length} ${items.length === 1 ? 'file' : 'files'} on this device, one after another.`;
    const stop = el('button', 'stop', 'Stop');
    stop.type = 'button';
    let stopped = false;
    stop.addEventListener('click', () => {
      stopped = true;
    });
    head.appendChild(stop);
    const list = el('div', 'rows');
    results.replaceChildren(head, list);

    const row = (item: SetItem, summary: Summary): HTMLElement => {
      const details = el('details', 'row');
      details.dataset.path = summary.path;
      const line = el('summary');
      line.appendChild(el('span', 'path', summary.path));
      const about = summary.failure !== undefined
        ? `fishifry failed on this file: ${summary.failure}`
        : `${summary.container ?? 'not a picture or video'}, ${bytesInWords(summary.size)}`;
      line.appendChild(el('span', 'detail', about));
      line.appendChild(chip('unfilter', summary));
      line.appendChild(chip('un-ai', summary));
      details.appendChild(line);
      const body = el('div', 'row-body');
      details.appendChild(body);
      // The full answer, with its outputs, is made when the row is opened and dropped when it is closed.
      let asked = 0;
      details.addEventListener('toggle', () => {
        asked += 1;
        const turn = asked;
        if (!details.open) {
          body.replaceChildren();
          return;
        }
        body.replaceChildren(el('p', 'working', 'Reading the file on this device.'));
        gate(item.input())
          .then((result) => {
            if (turn === asked && details.open) body.replaceChildren(fileSection(result, context, bridge, false));
          })
          .catch((error: unknown) => {
            if (turn === asked) body.replaceChildren(el('p', 'working', `fishifry failed: ${messageOf(error)}`));
          });
      });
      return details;
    };

    try {
      const run = await runSet(items, {
        gate: (input) => gate(input),
        each(summary, done, total) {
          if (mine !== generation) return;
          list.appendChild(row(items[summary.index] as SetItem, summary));
          progress.value = done;
          counted.textContent = `Answered ${done} of ${total}.`;
        },
        pause: () => new Promise<void>((resolve) => setTimeout(resolve, 0)),
        stopped: () => stopped || mine !== generation,
      });
      if (mine !== generation) return;
      stop.remove();
      progress.remove();
      counted.remove();
      const words = tallyWords(tally(run.summaries), run.stopped, items.length);
      head.appendChild(el('p', 'tally', words));
      shown(words, head);
    } catch (error) {
      fail(mine, error);
    }
  }

  // The photo library (iOS): the pick carries the library's identifier, so W1 can ask for the stored original.
  async function showLibraryAnswer(mine: number, input: MediaInput, picks: PlatformBridge, network: boolean): Promise<void> {
    const through = network ? withNetwork(picks) : picks;
    const result = await gate(withPixels(throughBridge(input, through), view));
    if (mine !== generation) return;
    const section = fileSection(result, base, through, true);
    results.replaceChildren(section);
    shown(announcement(result), section);

    const access = await picks.call<{ access?: unknown }>(W1_METHOD.access).then(
      (answer) => (typeof answer?.access === 'string' ? answer.access : undefined),
      () => undefined,
    );
    if (mine !== generation) return;
    const next = libraryFollowUp(access, result, network);
    const again = (allowNetwork: boolean) => async () => {
      status.textContent = 'Asking the photo library again.';
      await showLibraryAnswer(mine, input, picks, allowNetwork);
    };
    if (next === 'request-access') {
      section.appendChild(
        actionButton(
          'follow',
          'Let fishifry ask for the photo library, then look again',
          async () => {
            await picks.call<unknown>(W1_METHOD.requestAccess);
            await again(network)();
          },
          'Could not ask',
        ),
      );
    }
    if (next === 'allow-network') {
      section.appendChild(
        actionButton(
          'follow',
          'Allow Photos to download the original from iCloud, then look again',
          again(true),
          'Could not look again',
        ),
      );
      section.appendChild(
        el('p', 'hint', 'Photos does the download. fishifry itself sends and receives nothing.'),
      );
    }
  }

  async function answerFromLibrary(): Promise<void> {
    if (!bridge) return;
    const mine = begin('Opening the photo library.');
    try {
      const picks = rememberingPicks(bridge);
      held.push(picks.release);
      const input = await pickFromLibrary(picks.bridge);
      if (mine !== generation) return;
      if (input === null) {
        shown('Nothing was chosen.');
        return;
      }
      status.textContent = 'Reading the item on this device.';
      await showLibraryAnswer(mine, input, picks.bridge, false);
    } catch (error) {
      fail(mine, error);
    }
  }

  // The sensor (W4): one still picture, taken as sensor data.
  async function answerFromCamera(): Promise<void> {
    if (!bridge) return;
    const mine = begin('Asking the camera for its sensor data.');
    try {
      const shot = await captureStill(bridge);
      if ('refused' in shot) {
        if (mine !== generation) return;
        const section = el('section', 'answer');
        section.appendChild(el('h2', 'name', 'Camera'));
        for (const finding of shot.refused) {
          const card = el('section', `verdict ${finding.state}`);
          card.appendChild(findingBlock(finding, 'capture', bridge, true));
          section.appendChild(card);
        }
        results.replaceChildren(section);
        shown('The camera gave no sensor data. The reason is below.', section);
        return;
      }
      held.push(shot.release);
      if (mine !== generation) return;
      status.textContent = 'Developing the sensor data on this device.';
      const result = await gate(withPixels(shot.input, view));
      if (mine !== generation) return;
      const section = fileSection(result, base, bridge, true);
      results.replaceChildren(section);
      shown(announcement(result), section);
    } catch (error) {
      fail(mine, error);
    }
  }

  picker.addEventListener('change', () => {
    const file = picker.files?.[0];
    picker.value = '';
    if (file) void answerOne(file);
  });
  for (const input of [folder, several]) {
    input.addEventListener('change', () => {
      const files = Array.from(input.files ?? []);
      input.value = '';
      void answerSet(files);
    });
  }
  // A folder can be chosen only where the engine offers it. In the native shells the system's file chooser picks
  // files, not folders, so the choice is not offered there; several files can be chosen everywhere.
  if (device !== undefined || !('webkitdirectory' in HTMLInputElement.prototype)) {
    folder.hidden = true;
    folderLabel.hidden = true;
  }
  if (device?.has('W1')) {
    libraryButton.hidden = false;
    libraryButton.addEventListener('click', () => void answerFromLibrary());
  }
  if (device?.has('W4')) {
    captureButton.hidden = false;
    captureButton.addEventListener('click', () => void answerFromCamera());
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', start);
} else {
  start();
}
