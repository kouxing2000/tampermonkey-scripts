// DOM + UI layer. Pure logic lives in core.js; tunables live in config.js.

import {
  SHORTCUT,
  MIN_SIZE,
  DEFAULT_COL_WIDTH,
  GAP,
  SHOW_LAUNCH_BUTTON,
  ENABLE_DOWNLOAD,
  DOWNLOAD_CONCURRENCY,
  ZIP_FILENAME,
} from './config.js';

import {
  bestFromSrcset,
  parseBackgroundImageUrls,
  resolveUrl,
  isSkippableDataUri,
  shortcutLabel,
  matchesShortcut,
  isModifierKey,
  shortcutFromEvent,
  isValidShortcut,
  filenameFromUrl,
  uniquifyNames,
} from './core.js';

import { buildZip } from './zip.js';

const DL_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg>';

const Z = 2147483600; // sit above almost everything
const isMac = () => /Mac|iPhone|iPad|iPod/.test(navigator.platform);

const store = {
  get(k, d) {
    try {
      if (typeof GM_getValue === 'function') return GM_getValue(k, d);
      const raw = localStorage.getItem('mig_' + k);
      return raw == null ? d : (JSON.parse(raw) ?? d);
    } catch (e) {
      return d;
    }
  },
  set(k, v) {
    try {
      if (typeof GM_setValue === 'function') GM_setValue(k, v);
      else localStorage.setItem('mig_' + k, JSON.stringify(v));
    } catch (e) {
      /* ignore */
    }
  },
};

let open = false;
let images = []; // [{url, w, h}]
let lightboxIndex = -1;
let root, grid, scroller, lb, lbImg, lbCounter;
let launchBtn = null; // floating launcher, kept for live tooltip updates
let capturing = false; // the "press a new shortcut" overlay is listening
let busy = false; // a batch download is in flight
const selected = new Set(); // selected image URLs (survives re-render)

// The active open/close shortcut: a user-set override (persisted) if valid,
// otherwise the SHORTCUT default from config.js.
function currentShortcut() {
  const saved = store.get('shortcut', null);
  return saved && isValidShortcut(saved) ? saved : SHORTCUT;
}

// ---------- image collection ----------
// Exported for unit testing (test/collect.test.js); also used internally.
export function collect() {
  const seen = new Set();
  const out = [];
  // Don't scan our own gallery/launcher UI.
  const isOurs = (el) => el.closest && el.closest('.mig-root, .mig-launch');

  const push = (rawUrl, w, h) => {
    if (!rawUrl) return;
    if (isSkippableDataUri(rawUrl)) return;
    const url = resolveUrl(rawUrl, location.href);
    if (!url || seen.has(url)) return;
    seen.add(url);
    out.push({ url, w: w || 0, h: h || 0 });
  };

  // <img>, including lazy attributes and srcset
  document.querySelectorAll('img').forEach((img) => {
    if (isOurs(img)) return;
    const nat = { w: img.naturalWidth, h: img.naturalHeight };
    const rect = img.getBoundingClientRect();
    const w = nat.w || rect.width;
    const h = nat.h || rect.height;
    if (w && h && (w < MIN_SIZE || h < MIN_SIZE)) {
      // still allow if natural size is unknown (lazy/not loaded yet)
      if (nat.w && nat.h) return;
    }
    const candidate =
      img.currentSrc ||
      (img.srcset && bestFromSrcset(img.srcset)) ||
      img.getAttribute('data-src') ||
      img.getAttribute('data-original') ||
      img.getAttribute('data-lazy-src') ||
      (img.getAttribute('data-srcset') && bestFromSrcset(img.getAttribute('data-srcset'))) ||
      img.src;
    push(candidate, w, h);
  });

  // <picture><source srcset>
  document.querySelectorAll('source[srcset]').forEach((s) => {
    if (isOurs(s)) return;
    push(bestFromSrcset(s.srcset));
  });

  // CSS background-image
  document.querySelectorAll('*').forEach((el) => {
    if (isOurs(el)) return;
    const urls = parseBackgroundImageUrls(getComputedStyle(el).backgroundImage);
    if (!urls.length) return;
    const rect = el.getBoundingClientRect();
    if (rect.width < MIN_SIZE || rect.height < MIN_SIZE) return;
    urls.forEach((u) => push(u, rect.width, rect.height));
  });

  return out;
}

// ---------- downloading ----------
// Fetch raw bytes for a URL. Prefers GM_xmlhttpRequest so cross-origin images
// (the common case) bypass CORS; falls back to fetch() for same-origin / when
// no userscript manager is present (e.g. e2e injection).
function fetchBytes(url) {
  return new Promise((resolve, reject) => {
    if (typeof GM_xmlhttpRequest === 'function') {
      GM_xmlhttpRequest({
        method: 'GET',
        url,
        responseType: 'arraybuffer',
        onload: (res) => {
          if (res.status >= 200 && res.status < 300 && res.response) {
            resolve(new Uint8Array(res.response));
          } else {
            reject(new Error('HTTP ' + res.status));
          }
        },
        onerror: () => reject(new Error('network error')),
        ontimeout: () => reject(new Error('timeout')),
      });
      return;
    }
    fetch(url)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('HTTP ' + r.status))))
      .then((b) => resolve(new Uint8Array(b)))
      .catch(reject);
  });
}

function saveBlob(blob, name) {
  const u = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = u;
  a.download = name;
  a.style.display = 'none';
  document.documentElement.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 10000);
}

// Single-image download. GM_download handles cross-origin + the OS save dialog
// best; otherwise fetch the bytes ourselves and save a blob; last resort, open.
function downloadOne(url, index) {
  const name = filenameFromUrl(url, index);
  if (typeof GM_download === 'function') {
    try {
      GM_download({ url, name, onerror: () => saveViaFetch(url, name) });
      return;
    } catch (e) {
      /* fall through */
    }
  }
  saveViaFetch(url, name);
}

async function saveViaFetch(url, name) {
  try {
    const bytes = await fetchBytes(url);
    saveBlob(new Blob([bytes]), name);
  } catch (e) {
    window.open(url, '_blank', 'noopener');
  }
}

// Run an async worker over items with bounded concurrency, reporting progress.
async function runPool(items, limit, worker, onProgress) {
  const results = new Array(items.length);
  let next = 0;
  let done = 0;
  async function lane() {
    while (next < items.length) {
      const i = next++;
      results[i] = await worker(items[i], i);
      done++;
      if (onProgress) onProgress(done, items.length);
    }
  }
  const lanes = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, lane);
  await Promise.all(lanes);
  return results;
}

// Fetch every selected image's bytes (bounded concurrency) and bundle them
// into a single .zip. Returns how many made it in. Individual (non-zip) batch
// saving goes through downloadOne instead — see batchDownload — so it doesn't
// need to hold all bytes in memory or fight the browser's multi-download gate.
async function downloadZip(entries, onProgress) {
  const fetched = await runPool(
    entries,
    DOWNLOAD_CONCURRENCY,
    async (entry) => {
      try {
        return { ...entry, bytes: await fetchBytes(entry.url) };
      } catch (e) {
        return null;
      }
    },
    onProgress,
  );
  const ok = fetched.filter(Boolean);
  if (!ok.length) return { saved: 0, failed: entries.length };

  const names = uniquifyNames(ok.map((r) => filenameFromUrl(r.url, r.index)));
  const zip = buildZip(ok.map((r, k) => ({ name: names[k], bytes: r.bytes })));
  saveBlob(new Blob([zip], { type: 'application/zip' }), ZIP_FILENAME + '.zip');
  return { saved: ok.length, failed: entries.length - ok.length };
}

// ---------- UI ----------
function css() {
  const colW = store.get('colWidth', DEFAULT_COL_WIDTH);
  return `
.mig-root{position:fixed;inset:0;z-index:${Z};background:#0d0d0f;color:#e8e8ea;
  font:14px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;
  display:flex;flex-direction:column;}
.mig-bar{flex:0 0 auto;display:flex;align-items:center;gap:16px;padding:10px 16px;
  background:#16161a;border-bottom:1px solid #26262c;}
.mig-bar .mig-title{font-weight:600;letter-spacing:.2px;}
.mig-bar .mig-count{color:#9a9aa2;}
.mig-bar .mig-spacer{flex:1;}
.mig-bar label{display:flex;align-items:center;gap:8px;color:#b8b8c0;}
.mig-bar input[type=range]{accent-color:#7c6cff;}
.mig-bar button{background:#26262c;color:#e8e8ea;border:1px solid #34343c;border-radius:8px;
  padding:6px 12px;cursor:pointer;font-size:13px;}
.mig-bar button:hover{background:#34343c;}
.mig-bar button:disabled{opacity:.4;cursor:default;}
.mig-bar .mig-sep{width:1px;align-self:stretch;background:#2c2c34;margin:0 2px;}
.mig-bar .mig-selcount{color:#9a9aa2;min-width:74px;}
.mig-bar .mig-dlbtn{display:inline-flex;align-items:center;gap:6px;}
.mig-bar .mig-dlbtn svg{width:14px;height:14px;}
.mig-bar .mig-status{color:#b8b8c0;font-size:12px;}
.mig-bar label.mig-selall{cursor:pointer;}
.mig-scroll{flex:1 1 auto;overflow-y:auto;overflow-x:hidden;padding:${GAP}px;}
.mig-grid{column-width:${colW}px;column-gap:${GAP}px;column-fill:balance;}
.mig-tile{position:relative;break-inside:avoid;margin:0 0 ${GAP}px;border-radius:10px;overflow:hidden;
  background:#1a1a1f;cursor:zoom-in;display:block;line-height:0;
  border:1px solid #222228;transition:transform .12s ease,border-color .12s ease;}
.mig-tile:hover{transform:translateY(-2px);border-color:#7c6cff;}
.mig-tile.mig-sel{border-color:#7c6cff;box-shadow:0 0 0 2px #7c6cff inset;}
.mig-tile img{width:100%;height:auto;display:block;}
.mig-tile-ctl{position:absolute;top:8px;display:flex;align-items:center;justify-content:center;
  opacity:0;transition:opacity .12s ease;z-index:2;line-height:1;}
.mig-tile:hover .mig-tile-ctl,.mig-tile.mig-sel .mig-check{opacity:1;}
.mig-check{left:8px;width:20px;height:20px;margin:0;cursor:pointer;accent-color:#7c6cff;
  border-radius:4px;}
.mig-dl{right:8px;width:30px;height:30px;border:none;border-radius:8px;cursor:pointer;
  color:#fff;background:rgba(20,20,24,.78);box-shadow:0 2px 8px rgba(0,0,0,.4);padding:0;}
.mig-dl:hover{background:#7c6cff;}
.mig-dl svg{width:16px;height:16px;}
.mig-lb{position:fixed;inset:0;z-index:${Z + 1};background:rgba(8,8,10,.94);
  display:none;align-items:center;justify-content:center;}
.mig-lb.open{display:flex;}
.mig-lb img{max-width:92vw;max-height:88vh;object-fit:contain;border-radius:6px;
  box-shadow:0 12px 60px rgba(0,0,0,.6);}
.mig-lb-nav{position:absolute;top:64px;bottom:0;width:16vw;display:flex;align-items:center;
  cursor:pointer;color:#fff;font-size:40px;opacity:.4;user-select:none;z-index:2;}
.mig-lb-nav:hover{opacity:1;}
.mig-lb-prev{left:0;justify-content:flex-start;padding-left:20px;}
.mig-lb-next{right:0;justify-content:flex-end;padding-right:20px;}
.mig-lb-counter{position:absolute;top:18px;left:50%;transform:translateX(-50%);
  background:rgba(0,0,0,.5);padding:6px 14px;border-radius:20px;font-size:13px;z-index:4;}
.mig-lb-close{position:absolute;top:10px;right:16px;font-size:34px;line-height:1;cursor:pointer;
  color:#fff;opacity:.75;width:44px;height:44px;display:flex;align-items:center;
  justify-content:center;z-index:4;}
.mig-lb-close:hover{opacity:1;}
.mig-lb-dl{position:absolute;top:16px;right:70px;width:40px;height:40px;z-index:4;cursor:pointer;
  color:#fff;background:rgba(20,20,24,.7);border:none;border-radius:10px;opacity:.85;
  display:flex;align-items:center;justify-content:center;}
.mig-lb-dl:hover{opacity:1;background:#7c6cff;}
.mig-lb-dl svg{width:20px;height:20px;}
.mig-bar .mig-kbd-btn .mig-kbd-label{color:#cfc8ff;font-weight:600;}
.mig-empty{padding:60px 0;text-align:center;color:#9a9aa2;column-span:all;}
${captureCss()}`;
}

// Overlay styles, separable so the capture flow can inject them on their own
// when triggered before the gallery (and its main stylesheet) has been built.
function captureCss() {
  return `
.mig-capture{position:fixed;inset:0;z-index:${Z + 5};background:rgba(8,8,10,.6);
  display:flex;align-items:center;justify-content:center;
  font:14px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;}
.mig-capture-box{background:#16161a;color:#e8e8ea;border:1px solid #34343c;border-radius:14px;
  padding:24px 28px;text-align:center;box-shadow:0 12px 60px rgba(0,0,0,.6);min-width:300px;}
.mig-capture-title{font-weight:600;font-size:16px;margin-bottom:8px;}
.mig-capture-hint{color:#9a9aa2;font-size:13px;margin-bottom:16px;}
.mig-capture-preview{font-size:15px;color:#cfc8ff;background:#26262c;border-radius:8px;
  padding:10px 14px;min-height:20px;}
.mig-capture-reset{margin-top:14px;background:none;border:none;color:#9a9aa2;font-size:12px;
  cursor:pointer;text-decoration:underline;padding:4px;}
.mig-capture-reset:hover{color:#cfc8ff;}
`;
}

function build() {
  // css() already bundles the capture-overlay rules, so drop any standalone
  // capture stylesheet the menu path may have injected before the first open.
  const orphan = document.getElementById('mig-capture-style');
  if (orphan) orphan.remove();
  const style = document.createElement('style');
  style.id = 'mig-style';
  style.textContent = css();
  (document.head || document.documentElement).appendChild(style);

  root = document.createElement('div');
  root.className = 'mig-root';

  const colW = store.get('colWidth', DEFAULT_COL_WIDTH);
  const dlControls = ENABLE_DOWNLOAD
    ? `
  <span class="mig-sep"></span>
  <label class="mig-selall"><input type="checkbox" class="mig-selall-cb"> Select all</label>
  <span class="mig-selcount">0 selected</span>
  <button class="mig-dlbtn mig-dl-sel" disabled>${DL_ICON}<span>Download</span></button>
  <button class="mig-dlbtn mig-dl-zip" disabled>${DL_ICON}<span>ZIP</span></button>
  <span class="mig-status"></span>`
    : '';
  const lbDl = ENABLE_DOWNLOAD
    ? `<button class="mig-lb-dl" title="Download this image">${DL_ICON}</button>`
    : '';
  root.innerHTML = `
<div class="mig-bar">
  <span class="mig-title">Image Gallery</span>
  <span class="mig-count"></span>${dlControls}
  <span class="mig-spacer"></span>
  <label>Size
    <input type="range" class="mig-colrange" min="140" max="420" step="20" value="${colW}">
  </label>
  <button class="mig-kbd-btn">Shortcut: <span class="mig-kbd-label"></span></button>
  <button class="mig-close-btn">Close (Esc)</button>
</div>
<div class="mig-scroll"><div class="mig-grid"></div></div>
<div class="mig-lb">
  <span class="mig-lb-close">&times;</span>
  ${lbDl}
  <span class="mig-lb-counter"></span>
  <div class="mig-lb-nav mig-lb-prev">&#8249;</div>
  <img class="mig-lb-img" alt="">
  <div class="mig-lb-nav mig-lb-next">&#8250;</div>
</div>`;
  document.documentElement.appendChild(root);

  grid = root.querySelector('.mig-grid');
  scroller = root.querySelector('.mig-scroll');
  lb = root.querySelector('.mig-lb');
  lbImg = root.querySelector('.mig-lb-img');
  lbCounter = root.querySelector('.mig-lb-counter');

  root.querySelector('.mig-close-btn').addEventListener('click', close);
  root.querySelector('.mig-kbd-btn').addEventListener('click', beginCaptureShortcut);
  refreshShortcutLabel();
  root.querySelector('.mig-lb-close').addEventListener('click', (e) => {
    e.stopPropagation();
    closeLightbox();
  });
  root.querySelector('.mig-lb-prev').addEventListener('click', (e) => {
    e.stopPropagation();
    step(-1);
  });
  root.querySelector('.mig-lb-next').addEventListener('click', (e) => {
    e.stopPropagation();
    step(1);
  });
  // Click anywhere that isn't the image itself closes the lightbox.
  lb.addEventListener('click', (e) => {
    if (e.target !== lbImg) closeLightbox();
  });

  const range = root.querySelector('.mig-colrange');
  range.addEventListener('input', () => {
    const v = parseInt(range.value, 10);
    store.set('colWidth', v);
    grid.style.columnWidth = v + 'px';
  });

  if (ENABLE_DOWNLOAD) {
    root.querySelector('.mig-selall-cb').addEventListener('change', (e) => {
      toggleSelectAll(e.target.checked);
    });
    root.querySelector('.mig-dl-sel').addEventListener('click', () => batchDownload(false));
    root.querySelector('.mig-dl-zip').addEventListener('click', () => batchDownload(true));
    root.querySelector('.mig-lb-dl').addEventListener('click', (e) => {
      e.stopPropagation();
      if (lightboxIndex >= 0) downloadOne(images[lightboxIndex].url, lightboxIndex);
    });
  }
}

// ---------- selection + batch download ----------
function selectedEntries() {
  // Preserve gallery order and carry each image's index (for filename
  // ordinals); only URLs still present after re-render are kept.
  const out = [];
  images.forEach((im, i) => {
    if (selected.has(im.url)) out.push({ url: im.url, index: i });
  });
  return out;
}

function selectedUrls() {
  return selectedEntries().map((e) => e.url);
}

function setStatus(msg) {
  const el = root && root.querySelector('.mig-status');
  if (el) el.textContent = msg || '';
}

function updateSelUI() {
  if (!ENABLE_DOWNLOAD || !root) return;
  const n = selectedUrls().length;
  root.querySelector('.mig-selcount').textContent = n + ' selected';
  const selBtn = root.querySelector('.mig-dl-sel');
  const zipBtn = root.querySelector('.mig-dl-zip');
  selBtn.disabled = busy || n === 0;
  zipBtn.disabled = busy || n === 0;
  selBtn.querySelector('span').textContent = n ? `Download (${n})` : 'Download';
  zipBtn.querySelector('span').textContent = n ? `ZIP (${n})` : 'ZIP';
  const all = root.querySelector('.mig-selall-cb');
  all.checked = images.length > 0 && n === images.length;
  all.indeterminate = n > 0 && n < images.length;
}

function setSelected(url, on, tile) {
  if (on) selected.add(url);
  else selected.delete(url);
  if (tile) {
    tile.classList.toggle('mig-sel', on);
    const cb = tile.querySelector('.mig-check');
    if (cb) cb.checked = on;
  }
  updateSelUI();
}

function toggleSelectAll(on) {
  images.forEach((im) => (on ? selected.add(im.url) : selected.delete(im.url)));
  grid.querySelectorAll('.mig-tile').forEach((tile) => {
    tile.classList.toggle('mig-sel', on);
    const cb = tile.querySelector('.mig-check');
    if (cb) cb.checked = on;
  });
  updateSelUI();
}

async function batchDownload(asZip) {
  if (busy) return;
  const entries = selectedEntries();
  if (!entries.length) return;

  if (!asZip) {
    // Save each image on its own, routed through downloadOne so GM_download
    // queues them. Stagger the calls: firing many downloads in one synchronous
    // tick trips the browser's "multiple downloads" gate (and the no-GM
    // blob-anchor fallback would silently drop all but the first few).
    entries.forEach(({ url, index }, k) => {
      setTimeout(() => downloadOne(url, index), k * 200);
    });
    const word = entries.length > 1 ? 'images' : 'image';
    setStatus(`Saving ${entries.length} ${word}…`);
    setTimeout(() => setStatus(''), Math.max(4000, entries.length * 200 + 1500));
    return;
  }

  busy = true;
  updateSelUI();
  setStatus('Fetching 0/' + entries.length + '…');
  try {
    const { saved, failed } = await downloadZip(entries, (done, total) => {
      setStatus('Fetching ' + done + '/' + total + '…');
    });
    if (!saved) setStatus('Could not fetch any image');
    else if (failed) setStatus(`Done — saved ${saved}, ${failed} failed`);
    else setStatus(`Done — saved ${saved} to ${ZIP_FILENAME}.zip`);
  } catch (e) {
    setStatus('Download failed');
  } finally {
    busy = false;
    updateSelUI();
    setTimeout(() => setStatus(''), 4000);
  }
}

function render() {
  images = collect();
  grid.innerHTML = '';
  if (scroller) scroller.scrollTop = 0;
  root.querySelector('.mig-count').textContent = images.length + ' images';
  if (!images.length) {
    const e = document.createElement('div');
    e.className = 'mig-empty';
    e.textContent = 'No images found on this page.';
    grid.appendChild(e);
    return;
  }
  images.forEach((im, i) => {
    const tile = document.createElement('a');
    tile.className = 'mig-tile';
    tile.href = im.url;
    tile.addEventListener('click', (e) => {
      e.preventDefault();
      openLightbox(i);
    });
    const img = document.createElement('img');
    img.loading = 'lazy';
    img.src = im.url;
    img.addEventListener('error', () => {
      selected.delete(im.url);
      tile.remove();
      updateSelUI();
    });
    tile.appendChild(img);

    if (ENABLE_DOWNLOAD) {
      if (selected.has(im.url)) tile.classList.add('mig-sel');

      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.className = 'mig-tile-ctl mig-check';
      cb.checked = selected.has(im.url);
      cb.title = 'Select';
      cb.addEventListener('click', (e) => e.stopPropagation());
      cb.addEventListener('change', (e) => setSelected(im.url, e.target.checked, tile));
      tile.appendChild(cb);

      const dl = document.createElement('button');
      dl.className = 'mig-tile-ctl mig-dl';
      dl.title = 'Download';
      dl.innerHTML = DL_ICON;
      dl.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        downloadOne(im.url, i);
      });
      tile.appendChild(dl);
    }

    grid.appendChild(tile);
  });
  updateSelUI();
}

// ---------- lightbox ----------
function openLightbox(i) {
  lightboxIndex = i;
  lbImg.src = images[i].url;
  lbImg.alt = 'Image ' + (i + 1);
  lbCounter.textContent = i + 1 + ' / ' + images.length;
  lb.classList.add('open');
}
function closeLightbox() {
  lb.classList.remove('open');
  lightboxIndex = -1;
}
function step(dir) {
  if (lightboxIndex < 0 || !images.length) return;
  lightboxIndex = (lightboxIndex + dir + images.length) % images.length;
  openLightbox(lightboxIndex);
}

// ---------- open / close ----------
function openGallery() {
  if (open) return;
  if (!root) build();
  root.style.display = 'flex';
  open = true;
  render();
}
function close() {
  if (!open) return;
  closeLightbox();
  root.style.display = 'none';
  open = false;
}
function toggle() {
  open ? close() : openGallery();
}

// ---------- keyboard ----------
function onKeyDown(e) {
  if (capturing) return; // the rebind overlay owns the keyboard while open
  if (matchesShortcut(e, currentShortcut())) {
    e.preventDefault();
    toggle();
    return;
  }
  if (!open) return;
  if (lightboxIndex >= 0) {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeLightbox();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      step(1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      step(-1);
    }
  } else if (e.key === 'Escape') {
    e.preventDefault();
    close();
  }
}

// ---------- floating launcher button ----------
function createLauncher() {
  const s = document.createElement('style');
  s.textContent = `
.mig-launch{position:fixed;right:18px;bottom:18px;z-index:${Z - 1};
  width:48px;height:48px;border-radius:50%;border:none;cursor:pointer;
  background:#7c6cff;color:#fff;box-shadow:0 4px 16px rgba(0,0,0,.35);
  display:flex;align-items:center;justify-content:center;
  transition:transform .12s ease,background .12s ease;opacity:.9;}
.mig-launch:hover{transform:scale(1.08);background:#6a5af0;opacity:1;}
.mig-launch svg{width:22px;height:22px;}
`;
  (document.head || document.documentElement).appendChild(s);
  const btn = document.createElement('button');
  btn.className = 'mig-launch';
  btn.innerHTML =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>';
  btn.addEventListener('click', toggle);
  launchBtn = btn;
  refreshShortcutLabel();
  document.documentElement.appendChild(btn);
}

// Reflect the active shortcut wherever its label is shown live (the launcher
// tooltip, the gallery's shortcut button). The Tampermonkey menu label is set
// once at register time and refreshes on the next page load.
function refreshShortcutLabel() {
  const label = shortcutLabel(currentShortcut(), isMac());
  if (launchBtn) launchBtn.title = 'Open Image Gallery (' + label + ')';
  const kbd = root && root.querySelector('.mig-kbd-btn');
  if (kbd) {
    kbd.title = 'Click to change the shortcut (currently ' + label + ')';
    const kbdLabel = kbd.querySelector('.mig-kbd-label');
    if (kbdLabel) kbdLabel.textContent = label;
  }
}

// The platform's modifier names, shown in the capture overlay's hints.
function modifierHint() {
  return isMac() ? 'Control / Option / ⌘' : 'Ctrl / Alt';
}

// Drop any saved override so the shortcut falls back to the config.js default.
function resetShortcut() {
  store.set('shortcut', null);
  refreshShortcutLabel();
}

// Capture-the-next-combo flow. Works whether the gallery is open or closed:
// shows a small overlay, listens for one non-modifier keypress, validates it,
// and persists it. Esc or a backdrop click cancels; the reset link restores the
// config.js default.
function beginCaptureShortcut() {
  if (document.querySelector('.mig-capture')) return;
  ensureStyle();

  const defaultLabel = shortcutLabel(SHORTCUT, isMac());
  const overlay = document.createElement('div');
  overlay.className = 'mig-capture';
  overlay.innerHTML = `
<div class="mig-capture-box">
  <div class="mig-capture-title">Press the new gallery shortcut</div>
  <div class="mig-capture-hint">Hold ${modifierHint()} and a key. Esc to cancel.</div>
  <div class="mig-capture-preview">…</div>
  <button class="mig-capture-reset" type="button">Reset to default (${defaultLabel})</button>
</div>`;
  const preview = overlay.querySelector('.mig-capture-preview');

  function cleanup() {
    capturing = false;
    document.removeEventListener('keydown', onCap, true);
    overlay.remove();
  }
  // Show a confirmation, stop listening, and dismiss after a beat. Shared by
  // the save and reset paths.
  function confirmAndClose(message) {
    preview.textContent = message;
    document.removeEventListener('keydown', onCap, true);
    setTimeout(cleanup, 900);
  }
  function onCap(e) {
    e.preventDefault();
    e.stopPropagation();
    // Bare Escape cancels; Esc-with-modifiers is a legitimate shortcut.
    if (e.code === 'Escape' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
      cleanup();
      return;
    }
    if (isModifierKey(e.code)) {
      preview.textContent = shortcutLabel(shortcutFromEvent(e), isMac()) + '…';
      return;
    }
    const sc = shortcutFromEvent(e);
    if (!isValidShortcut(sc)) {
      preview.textContent = 'Add ' + modifierHint() + ' — a bare key would clash with normal page use';
      return;
    }
    store.set('shortcut', sc);
    refreshShortcutLabel();
    confirmAndClose('Saved: ' + shortcutLabel(sc, isMac()));
  }

  overlay.querySelector('.mig-capture-reset').addEventListener('click', () => {
    resetShortcut();
    confirmAndClose('Reset to default: ' + defaultLabel);
  });
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) cleanup();
  });
  capturing = true;
  document.addEventListener('keydown', onCap, true);
  document.documentElement.appendChild(overlay);
}

// The capture overlay's styles live in the gallery stylesheet, which only
// exists once build() has run. If the user invokes capture from the menu
// before ever opening the gallery, inject just the overlay styles on demand.
function ensureStyle() {
  if (document.getElementById('mig-style') || document.getElementById('mig-capture-style')) return;
  const s = document.createElement('style');
  s.id = 'mig-capture-style';
  s.textContent = captureCss();
  (document.head || document.documentElement).appendChild(s);
}

// ---------- entry point ----------
export function init() {
  document.addEventListener('keydown', onKeyDown, true);
  if (SHOW_LAUNCH_BUTTON) createLauncher();
  if (typeof GM_registerMenuCommand === 'function') {
    GM_registerMenuCommand('Open Image Gallery (' + shortcutLabel(currentShortcut(), isMac()) + ')', toggle);
    GM_registerMenuCommand('Set gallery shortcut…', beginCaptureShortcut);
    GM_registerMenuCommand('Reset gallery shortcut to default', resetShortcut);
  }
}
