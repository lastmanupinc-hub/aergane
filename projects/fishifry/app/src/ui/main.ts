// The one screen: choose a picture or video (one file, an export folder or several files, the photo library on
// iOS, the sensor on a device with the capture plugin), read the two verdicts, save what is handed over: a returned
// original, or a reversal (an estimate). What an answer looks like is made in render.ts.

import { Capacitor } from '@capacitor/core';
import type { Context } from '../core/considered.ts';
import { gate } from '../core/gate.ts';
import { fromBlob } from '../core/input.ts';
import type { MediaInput, PlatformBridge } from '../core/types.ts';
import { deviceFrom } from '../platform/bridge.ts';
import { webView, withPixels } from '../platform/pixels.ts';
import { messageOf } from '../platform/write.ts';
import { METHOD as W1_METHOD, pickFromLibrary, withNetwork } from '../ways/W1/index.ts';
import { captureStill } from '../ways/W4/index.ts';
import { announcement, itemsOfSet, libraryFollowUp, rememberingPicks, runSet, tally, tallyWords, throughBridge } from './flow.ts';
import type { SetItem, Summary } from './flow.ts';
import { actionButton, bytesInWords, chip, el, fileSection, findingBlock } from './render.ts';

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
          card.appendChild(findingBlock(finding, 'capture', bridge, 'state'));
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

  // The licences of the models the build carries (build.mjs puts the element there when it copies them). The text
  // is one of the app's own files, read when the person first opens it.
  const licences = document.getElementById('licences') as HTMLDetailsElement | null;
  const licenceText = licences?.querySelector('pre');
  const licenceFile = licences?.dataset.from;
  if (licences && licenceText && licenceFile) {
    let asked = false;
    licences.addEventListener('toggle', () => {
      if (!licences.open || asked) return;
      asked = true;
      fetch(new URL(licenceFile, document.baseURI).href)
        .then((response) => (response.ok ? response.text() : Promise.reject(new Error(`HTTP ${response.status}`))))
        .then((text) => {
          licenceText.textContent = text;
        })
        .catch((error: unknown) => {
          asked = false;
          licenceText.textContent = `The licences could not be read: ${messageOf(error)}`;
        });
    });
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', start);
} else {
  start();
}
