const verdict = document.getElementById('verdict');
const buttons = [...document.querySelectorAll('[data-drill]')];
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; n.textContent = text; return n; };
let turn = 0;

async function propose(button) {
  const mine = ++turn;
  buttons.forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
  verdict.replaceChildren(el('p', 'wait', button.dataset.drill === 'honest' ? 'The gate is running the app\'s tests. About 20 seconds…' : 'The gate is deciding…'));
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
  const [before, after] = await Promise.all(['first-run.json', 'after-run.json'].map(async (f) => (await fetch(f)).json()));
  const ns = 'http://www.w3.org/2000/svg';
  const add = (tag, attrs, text) => { const n = document.createElementNS(ns, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); if (text) n.textContent = text; svg.append(n); return n; };
  const top = 44, bottom = 310, most = 180000, calls = 84;
  const y = (v) => bottom - (v / most) * (bottom - top);
  for (const v of [0, 60000, 120000, 180000]) {
    add('line', { x1: 62, x2: 890, y1: y(v), y2: y(v), stroke: 'var(--rule)' });
    add('text', { x: 54, y: y(v) + 5, 'text-anchor': 'end' }, v ? `${v / 1000}k` : '0');
  }
  for (const [name, colour, left, runs] of [['Before', 'var(--no)', 62, before.sessions], ['After', 'var(--yes)', 492, after.steps]]) {
    const x = (i) => left + (i / (calls - 1)) * 398;
    add('text', { x: left, y: 24, style: `fill:${colour};font-weight:700` }, name);
    for (const s of runs) add('polyline', { points: s.ctx.map((v, i) => `${x(i)},${y(v)}`).join(' '), fill: 'none', stroke: colour, 'stroke-width': 2, 'stroke-opacity': .75 });
    add('text', { x: left, y: bottom + 28 }, 'call 1');
    add('text', { x: left + 398, y: bottom + 28, 'text-anchor': 'end' }, `call ${calls}`);
  }
}
chart();

const LANES = { primary: 'ærgane', 'S2-core': 'The app', W7: 'Undo colour and tone', W8: 'Undo a reshaped face', W9: 'Trace a photo to its source', W10: 'Spot made-up people' };
let events = null;
let playing = 0;

function line([, , state, text]) {
  if (state === 'act') return el('p', '', text);
  const passed = state === 'DETERMINISTIC_COMPLIANCE';
  const word = passed ? 'Passed' : state === 'ASLEEP' ? 'Stopped' : 'Refused';
  return el('p', passed ? 'gate' : 'gate no', `${word}: ${text}`);
}

/** Draws the run as it stood at a second of the recording. The film uses it too. */
async function showRun(second) {
  if (!events) events = await (await fetch('replay.json')).json();
  const box = document.getElementById('lanes');
  if (!box.children.length) {
    for (const [door, name] of Object.entries(LANES)) {
      const lane = el('div', 'lane', '');
      lane.dataset.door = door;
      lane.append(el('h3', '', name), el('div', '', ''));
      box.append(lane);
    }
  }
  let cost = 0;
  for (const lane of box.children) {
    const past = events.filter((e) => e[1] === lane.dataset.door && e[0] <= second);
    for (const e of past) cost += e[4] || 0;
    const last = past.length ? past.slice(-7) : [[0, '', 'act', 'Not started']];
    lane.lastChild.replaceChildren(...last.map(line));
  }
  document.getElementById('clock').textContent = `${Math.floor(second / 60)} of 62 minutes, $${cost.toFixed(2)} spent`;
}
window.showRun = showRun;

document.getElementById('play').addEventListener('click', () => {
  playing += 1;
  const mine = playing;
  const start = performance.now();
  const tick = async () => {
    if (mine !== playing) return;
    const second = Math.min(3744, ((performance.now() - start) / 1000) * 60);
    await showRun(second);
    if (second < 3744) setTimeout(tick, 120);
  };
  tick();
});
showRun(1500);
