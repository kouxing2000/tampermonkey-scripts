# Masonry Image Gallery

A Tampermonkey userscript that shows **every image on any page** as a smooth,
Pinterest-style masonry wall — with a lightbox, keyboard navigation, and a
live column-width slider.

It collects `<img>` (including lazy-load attributes and the largest `srcset`
candidate), `<picture><source>`, and CSS `background-image`s, de-duplicates
them, filters out tiny icons, and lays them out in a scrollable masonry grid.

## Install (use it)

You don't need Node to *use* the script — only to develop it.

1. Install the [Tampermonkey](https://www.tampermonkey.net/) extension.
2. Click **[Install](https://raw.githubusercontent.com/kouxing2000/tampermonkey-scripts/main/scripts/masonry-image-gallery/dist/masonry-image-gallery.user.js)** — Tampermonkey opens the install prompt and will auto-update the script on future versions.
   - Manual fallback: open [`dist/masonry-image-gallery.user.js`](dist/masonry-image-gallery.user.js), copy its contents, then Tampermonkey dashboard → **Create a new script** → paste → save.
3. On any page, press **Ctrl+Alt+G** (Control+Option+G on macOS), or click the
   floating grid button in the bottom-right corner, or use the Tampermonkey
   menu command.

> Incognito: enable `chrome://extensions` → Tampermonkey → **Allow in Incognito**.
> Manage/edit scripts from a normal window so they save permanently.

## Configure

All user-tunable settings live in one place: [`src/config.js`](src/config.js).

```js
export const SHORTCUT = { ctrl: true, alt: true, shift: false, meta: false, code: 'KeyG' };
export const MIN_SIZE = 80;             // ignore images smaller than this (px)
export const DEFAULT_COL_WIDTH = 240;   // masonry column width (px)
export const GAP = 12;                  // gap between tiles (px)
export const SHOW_LAUNCH_BUTTON = true; // floating corner button
```

The shortcut label shown in the button tooltip and the Tampermonkey menu is
derived from `SHORTCUT`, so changing that one object updates everything. On
macOS, `alt` = Option and `meta` = Command. `code` is the *physical* key
(`KeyG`, `KeyI`, `Digit1`, …), which is why it works reliably on Mac where
Option otherwise alters the typed character.

After editing config, run `npm run build` and re-install `dist/...user.js`.

## Develop

Run these from the **repo root**. The toolchain (vite, vite-plugin-monkey,
vitest, playwright) is shared across all scripts in the monorepo.

```bash
npm install
npm run build masonry-image-gallery   # -> dist/masonry-image-gallery.user.js
npm run dev   masonry-image-gallery   # hot-reload dev server (see below)
```

The build uses [`vite-plugin-monkey`](https://github.com/lisonge/vite-plugin-monkey)
(`vite.config.js`), which bundles the ES modules in `src/` and renders the
`==UserScript==` header from [`meta.json`](meta.json) — the single source of
truth for the header and `version`.

### Hot-reload for fast iteration

`npm run dev masonry-image-gallery` starts a dev server and prints an **Install**
URL. Open it once in Tampermonkey to install a tiny proxy script; after that,
every edit to `src/` live-updates in the browser — no rebuild, no re-paste.

## Test

```bash
npm test             # Vitest unit tests (run from repo root)
npm run test:e2e     # Playwright e2e — run `npm run build` first; needs `npx playwright install`
```

- **Unit tests** cover the logic most prone to silent regressions:
  - `test/core.test.js` — pure helpers: srcset selection, background-image URL
    extraction, URL resolution, data-URI filtering, shortcut label/matcher.
  - `test/collect.test.js` (jsdom) — `collect()` candidate selection, lazy-attr
    priority, and de-duplication.
- **E2E tests** (`test/e2e.spec.js`) load `test/fixtures/sample.html`, inject
  the **built** userscript, and verify real-browser behavior unit tests can't:
  gallery open/close, image collection + tiny-image filtering, lightbox
  open/Escape/arrow navigation + wrap-around, the `Ctrl+Alt+G` shortcut and
  tooltip label (guarding build-time constant folding), and that the close
  button isn't covered by the nav strips.

## Project layout

```
meta.json       # userscript header metadata + version (single source of truth)
vite.config.js  # feeds meta.json to vite-plugin-monkey; holds repo/update-URL coords
src/
  config.js     # user-tunable settings
  core.js       # pure, DOM-free logic (unit-tested)
  gallery.js    # DOM/UI: collect, render, lightbox, keyboard
  main.js       # entry point -> init()
dist/
  masonry-image-gallery.user.js   # built artifact (committed for install/auto-update)
test/
  core.test.js     # Vitest unit tests (pure logic)
  collect.test.js  # Vitest unit tests (jsdom: collect())
  e2e.spec.js      # Playwright e2e
  fixtures/sample.html
```

## Known limitations

- Cross-origin iframes can't be read (browser security; `@noframes` is set).
- Images that the page only lazy-loads on scroll won't exist in the DOM until
  you scroll near them — scroll the page first, then open the gallery.
- Some sites block hotlinking, so a few tiles may fail to load; those tiles
  remove themselves automatically.

## License

MIT — see [LICENSE](LICENSE).
