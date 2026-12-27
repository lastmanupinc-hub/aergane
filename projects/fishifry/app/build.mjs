// Builds the web core into dist/: one bundle (app.js) plus the static shell from web/.
// The same dist/ is what Capacitor copies into both native shells and what a web server serves as the demo.
import { build } from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';

await rm('dist', { recursive: true, force: true });
await mkdir('dist', { recursive: true });
await cp('web', 'dist', { recursive: true });
await build({
  entryPoints: ['src/ui/main.ts'],
  outfile: 'dist/app.js',
  bundle: true,
  format: 'iife',
  target: ['es2020'],
  platform: 'browser',
  sourcemap: false,
  minify: false,
  legalComments: 'none',
  logLevel: 'info',
});
