// DOM + UI layer. Pure logic lives in core.js; tunables live in config.js.

import {
  SHORTCUT,
  MIN_SIZE,
  DEFAULT_COL_WIDTH,
  GAP,
  SHOW_LAUNCH_BUTTON,
} from './config.js';

import {
  bestFromSrcset,
  parseBackgroundImageUrls,
  resolveUrl,
  isSkippableDataUri,
  shortcutLabel,
  matchesShortcut,
} from './core.js';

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
.mig-scroll{flex:1 1 auto;overflow-y:auto;overflow-x:hidden;padding:${GAP}px;}
.mig-grid{column-width:${colW}px;column-gap:${GAP}px;column-fill:balance;}
.mig-tile{break-inside:avoid;margin:0 0 ${GAP}px;border-radius:10px;overflow:hidden;
  background:#1a1a1f;cursor:zoom-in;display:block;line-height:0;
  border:1px solid #222228;transition:transform .12s ease,border-color .12s ease;}
.mig-tile:hover{transform:translateY(-2px);border-color:#7c6cff;}
.mig-tile img{width:100%;height:auto;display:block;}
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
.mig-empty{padding:60px 0;text-align:center;color:#9a9aa2;column-span:all;}
`;
}

function build() {
  const style = document.createElement('style');
  style.id = 'mig-style';
  style.textContent = css();
  (document.head || document.documentElement).appendChild(style);

  root = document.createElement('div');
  root.className = 'mig-root';

  const colW = store.get('colWidth', DEFAULT_COL_WIDTH);
  root.innerHTML = `
<div class="mig-bar">
  <span class="mig-title">Image Gallery</span>
  <span class="mig-count"></span>
  <span class="mig-spacer"></span>
  <label>Size
    <input type="range" class="mig-colrange" min="140" max="420" step="20" value="${colW}">
  </label>
  <button class="mig-close-btn">Close (Esc)</button>
</div>
<div class="mig-scroll"><div class="mig-grid"></div></div>
<div class="mig-lb">
  <span class="mig-lb-close">&times;</span>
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
    img.addEventListener('error', () => tile.remove());
    tile.appendChild(img);
    grid.appendChild(tile);
  });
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
  if (matchesShortcut(e, SHORTCUT)) {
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
  btn.title = 'Open Image Gallery (' + shortcutLabel(SHORTCUT, isMac()) + ')';
  btn.innerHTML =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>';
  btn.addEventListener('click', toggle);
  document.documentElement.appendChild(btn);
}

// ---------- entry point ----------
export function init() {
  document.addEventListener('keydown', onKeyDown, true);
  if (SHOW_LAUNCH_BUTTON) createLauncher();
  if (typeof GM_registerMenuCommand === 'function') {
    GM_registerMenuCommand('Open Image Gallery (' + shortcutLabel(SHORTCUT, isMac()) + ')', toggle);
  }
}
