// Serves demo/site/ on port 8080 (the Sprite's web port). The list of files is read once at start; a request
// is answered only from that list, so no path from a request ever reaches the file system. GET and HEAD only.
import { createServer } from 'node:http';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const site = join(dirname(fileURLToPath(import.meta.url)), 'site');
const TYPES = { html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', png: 'image/png', svg: 'image/svg+xml', json: 'application/json' };

const files = new Map();
for (const entry of readdirSync(site, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue;
  const full = join(entry.parentPath, entry.name);
  const url = '/' + full.slice(site.length + 1).split('\\').join('/');
  const type = TYPES[entry.name.slice(entry.name.lastIndexOf('.') + 1)];
  if (type) files.set(url, { type, body: readFileSync(full) });
}
for (const [url, file] of [...files]) {
  if (url.endsWith('/index.html')) files.set(url.slice(0, -'index.html'.length), file);
}

createServer((request, response) => {
  const path = (request.url ?? '/').split('?')[0];
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { allow: 'GET, HEAD' }).end();
    return;
  }
  if (path === '/app') {
    response.writeHead(308, { location: '/app/' }).end();
    return;
  }
  const file = files.get(path);
  if (!file) {
    response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('not found');
    return;
  }
  response.writeHead(200, {
    'content-type': file.type,
    'content-length': file.body.length,
    'cache-control': 'no-cache',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
  });
  response.end(request.method === 'HEAD' ? undefined : file.body);
}).listen(8080, '0.0.0.0', () => console.log(`serving ${files.size} paths on 8080`));
