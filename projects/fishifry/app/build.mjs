// Builds the web core into dist/: one bundle (app.js) plus the static shell from web/.
// The same dist/ is what Capacitor copies into both native shells and what a web server serves as the demo.
//
// Way W8's models and their runtime are not part of the bundle and not in the home: `projects/fishifry/fetch-w8`
// lays them out in ~/toolchains/w8-assets/app (or the folder named by FISHIFRY_W8_ASSETS), and this build copies
// them to dist/w8/, each file checked against the SHA-256 the way itself names (src/ways/W8/models.ts). A file that
// is not the one named stops the build. Where the folder is absent the build is made without it and says so: W8
// then answers NO_DETERMINISTIC_OUTCOME naming the missing file. With FISHIFRY_W8_REQUIRED=1 an absent folder stops
// the build instead.
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { MODELS, RUNTIME } from './src/ways/W8/models.ts';

/** The licences of what dist/w8/ carries; they stay beside the models (Apache-2.0, section 4). */
const W8_LICENCES = 'LICENSES.txt';
const LICENCES_MARK = /<!-- licences:[^>]*-->/;
const LICENCES_SHOWN =
  '<details id="licences" data-from="w8/LICENSES.txt"><summary>Licences of the models in this build</summary><pre></pre></details>';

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

const assets = process.env.FISHIFRY_W8_ASSETS || join(homedir(), 'toolchains', 'w8-assets', 'app');
const page = await readFile('dist/index.html', 'utf8');
if (!LICENCES_MARK.test(page)) throw new Error('web/index.html has no place for the licences line');
if (existsSync(assets)) {
  await mkdir('dist/w8', { recursive: true });
  let bytes = 0;
  for (const identity of [...RUNTIME.files, ...Object.values(MODELS)]) {
    const data = await readFile(join(assets, identity.file));
    const got = createHash('sha256').update(data).digest('hex');
    if (got !== identity.sha256) {
      throw new Error(`${join(assets, identity.file)} has SHA-256 ${got}; way W8 names ${identity.sha256}. Run projects/fishifry/fetch-w8 again.`);
    }
    await copyFile(join(assets, identity.file), join('dist/w8', identity.file));
    bytes += data.length;
  }
  await copyFile(join(assets, W8_LICENCES), join('dist/w8', W8_LICENCES));
  await writeFile('dist/index.html', page.replace(LICENCES_MARK, LICENCES_SHOWN));
  console.log(`  dist/w8/  ${(bytes / 2 ** 20).toFixed(1)} MiB: way W8's models and runtime, each the file the way names, with ${W8_LICENCES}`);
} else {
  if (process.env.FISHIFRY_W8_REQUIRED === '1') {
    throw new Error(`way W8's models are not at ${assets}. Run projects/fishifry/fetch-w8, or name the folder in FISHIFRY_W8_ASSETS.`);
  }
  await writeFile('dist/index.html', page.replace(LICENCES_MARK, ''));
  console.log(`  dist/w8/  not made: ${assets} does not exist. In this build way W8 answers NO_DETERMINISTIC_OUTCOME and names the missing file.`);
}
