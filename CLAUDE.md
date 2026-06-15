# tampermonkey-scripts — project guide

A monorepo of Tampermonkey/Violentmonkey/Greasemonkey userscripts. Each script
is fully self-contained under `scripts/<slug>/` so any one can be extracted to
its own repo later with minimal effort.

## Layout

```
scripts/<slug>/
  meta.json        single source of truth for the ==UserScript== header
  vite.config.js   feeds meta.json to vite-plugin-monkey; reads REPO coords for update URLs
  src/main.js      entry; imports the rest of src/
  src/core.js      pure, DOM-free logic (unit-tested)
  src/gallery.js   DOM/UI layer
  src/config.js    user-tunable constants
  test/            *.test.js (vitest) + *.spec.js (playwright e2e)
  dist/<slug>.user.js   COMMITTED build output (auto-update reads it via raw URL)
shared/            cross-script helpers; extract on the 2nd copy-paste, not before
build.js           builds all scripts (or `node build.js <slug>`)
dev.js             hot-reload dev server for one script
```

## Commands

- `npm run build [slug]` — build all scripts, or one. Output → `scripts/<slug>/dist/`.
- `npm run dev <slug>` — vite-plugin-monkey hot-reload server. Open the printed
  Install URL once in Tampermonkey (installs a proxy script); then `src/` edits
  live-update in the browser. No rebuild/re-paste.
- `npm test` — vitest unit tests (all scripts).
- `npm run test:e2e` — playwright e2e. **Build first** — e2e injects the built
  `dist/<slug>.user.js` into a fixture page.

## Conventions / gotchas

- **`meta.json` is the source of truth** for a script's header and `version`.
  Bump `version` there and rebuild to ship an update; never hand-edit the header
  in `dist/`.
- **Update URLs** (`@downloadURL`/`@updateURL`/`@namespace`) are derived from the
  `REPO` const in each `vite.config.js` (`kouxing2000/tampermonkey-scripts`,
  branch `main`). They only resolve after the repo is public on GitHub.
- **`dist/` is committed on purpose** — it's the install/auto-update target. Keep
  it in sync: rebuild before committing source changes.
- **esbuild/vite constant-folds `config.js` into consumers.** e.g. `SHORTCUT`'s
  properties get inlined into `matchesShortcut`/`shortcutLabel` and unused fields
  stripped, so the built `SHORTCUT` may read `{ code: "KeyG" }`. This is
  semantically identical — **verify built behavior, not built structure.** The
  `Ctrl+Alt+G` and tooltip e2e tests guard this against minifier regressions.
- **Testing split:** pure logic → vitest in `test/*.test.js` (`core.js` fully
  covered; `collect.test.js` uses `// @vitest-environment jsdom`). jsdom has no
  layout (`getBoundingClientRect` is zero) and never loads images
  (`naturalWidth === 0`), so **size filtering and background-image collection
  can only be asserted in the Playwright e2e**, not jsdom.
- **Grants:** `autoGrant: false` in `vite.config.js` — list grants explicitly in
  `meta.json` (source uses bare guarded globals like `typeof GM_getValue`, which
  auto-detect doesn't reliably catch).

## Adding a script

1. `mkdir scripts/<slug>`; add `meta.json`, copy a `vite.config.js` (it reads
   `meta.json`, so usually no edits), `src/main.js`, `README.md`.
2. `npm run build <slug>`.
3. Add a row to the README table.
