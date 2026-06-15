// Build every script (or a named subset) by running vite build against each
// scripts/<slug>/vite.config.js. Usage:
//   node build.js                       build all scripts
//   node build.js masonry-image-gallery build one script
import { build } from 'vite';
import { readdirSync, existsSync, lstatSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = dirname(fileURLToPath(import.meta.url));
const scriptsDir = join(root, 'scripts');

function discoverScripts() {
  if (!existsSync(scriptsDir)) return [];
  return readdirSync(scriptsDir)
    .filter((d) => lstatSync(join(scriptsDir, d)).isDirectory())
    .filter((d) => existsSync(join(scriptsDir, d, 'vite.config.js')));
}

const filter = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const targets = filter.length ? filter : discoverScripts();

if (!targets.length) {
  console.log('No scripts found under scripts/*/vite.config.js');
  process.exit(0);
}

for (const slug of targets) {
  const configFile = join(scriptsDir, slug, 'vite.config.js');
  if (!existsSync(configFile)) {
    console.error(`Skipping ${slug}: no vite.config.js`);
    continue;
  }
  console.log(`Building ${slug}…`);
  await build({ configFile, logLevel: 'warn' });
}
console.log('Done.');
