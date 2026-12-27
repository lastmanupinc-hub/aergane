const verdict = document.getElementById('verdict');
const buttons = [...document.querySelectorAll('[data-drill]')];
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; n.textContent = text; return n; };
let turn = 0;

async function propose(button) {
  const mine = ++turn;
  buttons.forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
  verdict.replaceChildren(el('p', 'wait', 'The gate is deciding…'));
  let answer;
  try {
    const response = await fetch(`/drill/${button.dataset.drill}`, { method: 'POST' });
    answer = await response.json();
    if (!response.ok) throw new Error(answer.error);
  } catch (error) {
    if (mine === turn) verdict.replaceChildren(el('p', 'wait', error.message || 'The Sprite did not answer. Try again.'));
    return;
  }
  if (mine !== turn) return;
  const parts = [el('p', 'said', `The agent says: “${answer.said}”`), el('p', `stamp ${answer.state}`, answer.state)];
  const why = answer.condition;
  parts.push(el('p', '', why[0].toUpperCase() + why.slice(1) + '.'));
  if (answer.check && answer.check !== 'true') parts.push(el('pre', '', `$ ${answer.check}${answer.output ? `\n${answer.output}` : ''}`));
  parts.push(el('p', 'note', `Decided on the Sprite in ${answer.ms < 1000 ? `${answer.ms} ms` : `${(answer.ms / 1000).toFixed(1)} s`}. Every refusal on file is still intact.`));
  verdict.replaceChildren(...parts);
}
buttons.forEach((b) => b.addEventListener('click', () => propose(b)));

async function chart() {
  const svg = document.getElementById('chart');
  const data = await (await fetch('first-run.json')).json();
  const ns = 'http://www.w3.org/2000/svg';
  const add = (tag, attrs, text) => { const n = document.createElementNS(ns, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); if (text) n.textContent = text; svg.append(n); return n; };
  const left = 62, right = 890, top = 14, bottom = 300, most = 180000;
  const calls = Math.max(...data.sessions.map((s) => s.ctx.length));
  const x = (i) => left + (i / (calls - 1)) * (right - left);
  const y = (v) => bottom - (v / most) * (bottom - top);
  for (const v of [0, 60000, 120000, 180000]) {
    add('line', { x1: left, x2: right, y1: y(v), y2: y(v), stroke: 'var(--rule)' });
    add('text', { x: left - 8, y: y(v) + 5, 'text-anchor': 'end' }, v ? `${v / 1000}k` : '0');
  }
  for (const s of data.sessions) add('polyline', { points: s.ctx.map((v, i) => `${x(i)},${y(v)}`).join(' '), fill: 'none', stroke: s.sub ? 'var(--no)' : 'var(--soft)', 'stroke-width': s.sub ? 2 : 1.5, 'stroke-opacity': s.sub ? .75 : .8 });
  add('line', { x1: left, x2: right, y1: y(12800), y2: y(12800), stroke: 'var(--yes)', 'stroke-width': 4 });
  add('text', { x: right, y: y(12800) - 10, 'text-anchor': 'end', style: 'fill:var(--yes);font-weight:700' }, 'the files a step is now sent, about 12.8k');
  add('text', { x: left, y: bottom + 28 }, 'first call of a session');
  add('text', { x: right, y: bottom + 28, 'text-anchor': 'end' }, `call ${calls}`);
  add('text', { x: x(4), y: top + 14, style: 'fill:var(--no);font-weight:700' }, 'sub-agents, tokens carried per call');
}
chart();
