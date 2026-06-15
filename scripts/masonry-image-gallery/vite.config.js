import { defineConfig } from 'vite';
import monkey from 'vite-plugin-monkey';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// meta.json stays the single source of truth for this script's userscript
// header; this config just feeds it to vite-plugin-monkey.
const here = dirname(fileURLToPath(import.meta.url));
const meta = JSON.parse(readFileSync(join(here, 'meta.json'), 'utf8'));

// Repo coordinates → auto-update URLs. Must match where dist/ is committed.
const REPO = { owner: 'kouxing2000', name: 'tampermonkey-scripts', branch: 'main' };
const distUrl = `https://raw.githubusercontent.com/${REPO.owner}/${REPO.name}/${REPO.branch}/scripts/${meta.slug}/dist/${meta.slug}.user.js`;

export default defineConfig({
  build: {
    outDir: join(here, 'dist'),
    emptyOutDir: false,
  },
  plugins: [
    monkey({
      entry: join(here, 'src/main.js'),
      userscript: {
        name: meta.name,
        namespace: `https://github.com/${REPO.owner}/${REPO.name}`,
        version: meta.version,
        description: meta.description,
        author: meta.author,
        match: meta.match,
        ...(meta.include ? { include: meta.include } : {}),
        ...(meta.require ? { require: meta.require } : {}),
        ...(meta.connect ? { connect: meta.connect } : {}),
        grant: meta.grant,
        'run-at': meta.runAt,
        noframes: meta.noframes,
        downloadURL: distUrl,
        updateURL: distUrl,
      },
      build: {
        fileName: `${meta.slug}.user.js`,
        // Source uses bare guarded globals (typeof GM_x === 'function'); list
        // grants explicitly in meta.json rather than relying on detection.
        autoGrant: false,
      },
    }),
  ],
});
