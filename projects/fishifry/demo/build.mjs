// Builds the demo site: one page that shows the agent's own record (goal, doors, keys, boundaries, current
// state) and, under /app/, the fishifry web build exactly as it goes into the Android and iOS shells.
// Input: fixed files of the home. Output: demo/site/ (ignored by git). No clock, no network, no randomness.
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const home = join(here, '..', '..', '..');
const site = join(here, 'site');
const dist = join(here, '..', 'app', 'dist');

const esc = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const inline = (text) =>
  esc(text)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, '<a href="$2" rel="noopener">$1</a>');

/** Markdown as the home writes it: headings, bullets, tables, quotes, fenced code, paragraphs. */
function markdown(source, depth) {
  const out = [];
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.startsWith('```')) {
      const code = [];
      i += 1;
      while (i < lines.length && !lines[i].startsWith('```')) code.push(lines[i++]);
      i += 1;
      out.push(`<pre>${esc(code.join('\n'))}</pre>`);
    } else if (/^#{1,6} /.test(line)) {
      const level = Math.min(6, line.indexOf(' ') + depth);
      out.push(`<h${level}>${inline(line.replace(/^#+ /, ''))}</h${level}>`);
      i += 1;
    } else if (line.startsWith('|')) {
      const rows = [];
      while (i < lines.length && lines[i].startsWith('|')) rows.push(lines[i++]);
      const cells = (row) => row.replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim());
      const body = rows.filter((row) => !/^\|[\s:|-]+\|$/.test(row));
      const head = body.shift();
      out.push(
        '<div class="table"><table><thead><tr>' +
          cells(head).map((cell) => `<th>${inline(cell)}</th>`).join('') +
          '</tr></thead><tbody>' +
          body.map((row) => '<tr>' + cells(row).map((cell) => `<td>${inline(cell)}</td>`).join('') + '</tr>').join('') +
          '</tbody></table></div>',
      );
    } else if (/^\s*- /.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*- /.test(lines[i])) items.push(lines[i++].replace(/^\s*- /, ''));
      out.push('<ul>' + items.map((item) => `<li>${inline(item)}</li>`).join('') + '</ul>');
    } else if (line.startsWith('>')) {
      const quote = [];
      while (i < lines.length && lines[i].startsWith('>')) quote.push(lines[i++].replace(/^> ?/, ''));
      out.push(`<blockquote>${inline(quote.join(' '))}</blockquote>`);
    } else if (line.trim() === '') {
      i += 1;
    } else {
      const text = [];
      while (i < lines.length && lines[i].trim() !== '' && !/^(#{1,6} |\||\s*- |>|```)/.test(lines[i])) text.push(lines[i++]);
      out.push(`<p>${inline(text.join(' '))}</p>`);
    }
  }
  return out.join('\n');
}

const read = (path) => readFileSync(join(home, path), 'utf8');
const section = (id, title, path, open) =>
  `<details id="${id}"${open ? ' open' : ''}><summary>${esc(title)} <span class="path">${esc(path)}</span></summary>\n${markdown(read(path), 2)}\n</details>`;

const boundaries = readdirSync(join(home, 'memory', 'boundaries'))
  .filter((name) => /^B-\d+\.md$/.test(name))
  .sort();

const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'">
<title>ærgane: an agent on a Fly.io Sprite, building fishifry</title>
<link rel="stylesheet" href="site.css">
</head>
<body>
<main>
<header>
<h1>ærgane</h1>
<p class="lead">An agent that runs on a Fly.io Sprite and builds software from a one-line trajectory. Every step it proposes is answered by a gate with exactly one of four states; a refusal is recorded word for word with the body that issued it, and what clears it is stored as a key. This page is its own record, as it stands in its home folder, and the app it is building.</p>
<p><a class="button" href="app/">Open fishifry (the web build that goes into the Android and iOS shells)</a></p>
</header>
${section('goal', 'The trajectory', 'core/GOALS.md', true)}
${section('current', 'Where it is now', 'projects/fishifry/CURRENT.md', true)}
${section('doors', 'Doors, ways and meta-gates', 'memory/doors/PARTITION.md', true)}
${section('library', 'The library: keys and boundaries', 'memory/MEMORY.md', true)}
<h2>Refusals, word for word</h2>
${boundaries.map((name) => section(name.replace('.md', ''), name.replace('.md', ''), `memory/boundaries/${name}`, false)).join('\n')}
<h2>What it runs by</h2>
${section('rules', 'Rules', 'core/RULES.md', false)}
${section('order', 'Build order', 'core/BUILD_ORDER.md', false)}
${section('meaning', 'What "unfilter" and "un-AI" mean here', 'projects/fishifry/facts/F-0005-meaning.md', false)}
</main>
</body>
</html>
`;

rmSync(site, { recursive: true, force: true });
mkdirSync(site, { recursive: true });
writeFileSync(join(site, 'index.html'), page);
cpSync(join(here, 'site.css'), join(site, 'site.css'));
cpSync(dist, join(site, 'app'), { recursive: true });
console.log(`demo site: ${site}`);
