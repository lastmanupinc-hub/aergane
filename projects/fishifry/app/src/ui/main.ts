// The one screen: pick a picture or video, read the two verdicts, save any returned original.

import { gate } from '../core/gate.ts';
import { fromBlob } from '../core/input.ts';
import type { Finding, GateResult, State, Verdict } from '../core/types.ts';
import { outputName } from '../core/name.ts';
import { save } from './save.ts';

const STATE_WORDS: Readonly<Record<State, string>> = {
  DETERMINISTIC_COMPLIANCE: 'Returned',
  DETERMINISTIC_VIOLATION: 'Nothing earlier exists',
  NO_DETERMINISTIC_OUTCOME: 'Cannot be determined',
  INVALID_INPUT: 'Not a picture or video',
};

const TITLES = { unfilter: 'Unfilter', 'un-ai': 'Un-AI' } as const;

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

function findingBlock(finding: Finding, sourceName: string): HTMLElement {
  const block = el('div', 'finding');
  block.appendChild(el('p', 'way', finding.way === 'gate' ? 'fishifry' : `Way ${finding.way}`));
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
    const button = el('button', 'save', `Save ${fileName} (${bytesInWords(output.bytes.length)})`);
    const status = el('p', 'status');
    button.addEventListener('click', () => {
      status.textContent = '';
      save(output, fileName).catch((error: unknown) => {
        status.textContent = `Could not save: ${error instanceof Error ? error.message : String(error)}`;
      });
    });
    block.appendChild(button);
    block.appendChild(status);
  }
  return block;
}

function verdictCard(verdict: Verdict, sourceName: string): HTMLElement {
  const card = el('section', `verdict ${verdict.state}`);
  card.appendChild(el('h2', undefined, TITLES[verdict.operation]));
  card.appendChild(el('p', 'state', STATE_WORDS[verdict.state]));
  card.appendChild(el('p', 'state-code', verdict.state));
  for (const finding of verdict.deciding) card.appendChild(findingBlock(finding, sourceName));
  return card;
}

function show(result: GateResult, into: HTMLElement): void {
  into.replaceChildren();
  const file = el('section', 'file');
  file.appendChild(el('p', 'name', result.name));
  const container = result.container;
  file.appendChild(
    el('p', 'detail', container ? `${container.kind}, ${container.format}, ${bytesInWords(result.size)}` : bytesInWords(result.size)),
  );
  into.appendChild(file);
  into.appendChild(verdictCard(result.unfilter, result.name));
  into.appendChild(verdictCard(result.unAi, result.name));
}

function start(): void {
  const picker = document.getElementById('picker') as HTMLInputElement;
  const results = document.getElementById('results') as HTMLElement;
  picker.addEventListener('change', () => {
    const file = picker.files?.[0];
    if (!file) return;
    results.replaceChildren(el('p', 'working', 'Reading the file on this device.'));
    gate(fromBlob(file.name, file))
      .then((result) => show(result, results))
      .catch((error: unknown) => {
        results.replaceChildren(
          el('p', 'working', `fishifry failed: ${error instanceof Error ? error.message : String(error)}`),
        );
      })
      .finally(() => {
        picker.value = '';
      });
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', start);
} else {
  start();
}
