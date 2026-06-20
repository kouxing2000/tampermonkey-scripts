// Pure, DOM-free logic. Everything here is unit-tested in test/core.test.js.

/**
 * Pick the highest-resolution candidate from a srcset string.
 * Scores `w` descriptors by pixel width and `x` descriptors by density.
 * @param {string} srcset
 * @returns {string|null}
 */
export function bestFromSrcset(srcset) {
  if (!srcset) return null;
  let best = null;
  let bestScore = -1;
  for (const part of srcset.split(',')) {
    const tokens = part.trim().split(/\s+/);
    const url = tokens[0];
    if (!url) continue;
    let score = 1;
    const d = tokens[1];
    if (d) {
      if (d.endsWith('w')) score = parseInt(d, 10) || 1;
      else if (d.endsWith('x')) score = (parseFloat(d) || 1) * 1000;
    }
    if (score > bestScore) {
      bestScore = score;
      best = url;
    }
  }
  return best;
}

/**
 * Extract url(...) targets from a CSS background-image value.
 * Ignores gradients and empty values.
 * @param {string} bg
 * @returns {string[]}
 */
export function parseBackgroundImageUrls(bg) {
  if (!bg || bg === 'none') return [];
  const out = [];
  const re = /url\((['"]?)(.*?)\1\)/g;
  let m;
  while ((m = re.exec(bg)) !== null) {
    if (m[2]) out.push(m[2]);
  }
  return out;
}

/**
 * Resolve a possibly-relative URL against a base. Returns null on failure.
 * @param {string} url
 * @param {string} base
 * @returns {string|null}
 */
export function resolveUrl(url, base) {
  try {
    return new URL(url, base).href;
  } catch (e) {
    return null;
  }
}

/**
 * Inline data URIs we never want to collect (animated/vector placeholders).
 * @param {string} url
 * @returns {boolean}
 */
export function isSkippableDataUri(url) {
  return /^data:image\/(gif|svg)/i.test(url || '');
}

/**
 * Build a human-readable label for a shortcut definition.
 * @param {{ctrl?:boolean,alt?:boolean,shift?:boolean,meta?:boolean,code:string}} shortcut
 * @param {boolean} isMac
 * @returns {string}
 */
export function shortcutLabel(shortcut, isMac) {
  const parts = [];
  if (shortcut.ctrl) parts.push(isMac ? 'Control' : 'Ctrl');
  if (shortcut.alt) parts.push(isMac ? 'Option' : 'Alt');
  if (shortcut.shift) parts.push('Shift');
  if (shortcut.meta) parts.push(isMac ? 'Command' : 'Win');
  parts.push((shortcut.code || '').replace(/^Key|^Digit/, ''));
  return parts.join('+');
}

/**
 * Strict modifier match: every modifier must equal the config, and the
 * physical key (e.code) must match. Strictness prevents accidental triggers.
 * @param {KeyboardEvent|{ctrlKey:boolean,altKey:boolean,shiftKey:boolean,metaKey:boolean,code:string}} e
 * @param {{ctrl?:boolean,alt?:boolean,shift?:boolean,meta?:boolean,code:string}} shortcut
 * @returns {boolean}
 */
export function matchesShortcut(e, shortcut) {
  return (
    e.ctrlKey === !!shortcut.ctrl &&
    e.altKey === !!shortcut.alt &&
    e.shiftKey === !!shortcut.shift &&
    e.metaKey === !!shortcut.meta &&
    e.code === shortcut.code
  );
}

// Physical codes that are themselves modifier keys — pressing one alone can't
// be a shortcut, so the capture flow ignores them (and waits for the real key).
const MODIFIER_CODES = new Set([
  'ShiftLeft', 'ShiftRight',
  'ControlLeft', 'ControlRight',
  'AltLeft', 'AltRight',
  'MetaLeft', 'MetaRight',
  'OSLeft', 'OSRight',
]);

/**
 * Is this physical key code a modifier key (Ctrl/Alt/Shift/Meta)?
 * @param {string} code an e.code value
 * @returns {boolean}
 */
export function isModifierKey(code) {
  return MODIFIER_CODES.has(code);
}

/**
 * Build a shortcut definition from a captured keyboard event.
 * @param {KeyboardEvent|{ctrlKey:boolean,altKey:boolean,shiftKey:boolean,metaKey:boolean,code:string}} e
 * @returns {{ctrl:boolean,alt:boolean,shift:boolean,meta:boolean,code:string}}
 */
export function shortcutFromEvent(e) {
  return {
    ctrl: !!e.ctrlKey,
    alt: !!e.altKey,
    shift: !!e.shiftKey,
    meta: !!e.metaKey,
    code: e.code,
  };
}

/**
 * Reject footgun shortcuts. A bare key (no Ctrl/Alt/Meta) hijacks normal page
 * use — not just letters/digits but Space (scroll), Enter/Tab (forms), the
 * arrows (which also collide with the lightbox nav), Numpad keys, etc. So only
 * a small set that never fires during ordinary typing/navigation — the function
 * keys F1–F24 — is allowed on its own; everything else needs a non-shift
 * modifier. (Shift alone doesn't count — Shift+G still produces a typed "G".)
 * @param {{ctrl?:boolean,alt?:boolean,shift?:boolean,meta?:boolean,code?:string}} s
 * @returns {boolean}
 */
export function isValidShortcut(s) {
  if (!s || typeof s.code !== 'string' || !s.code) return false;
  if (isModifierKey(s.code)) return false;
  const hasModifier = !!(s.ctrl || s.alt || s.meta);
  const isFunctionKey = /^F([1-9]|1[0-9]|2[0-4])$/.test(s.code);
  return hasModifier || isFunctionKey;
}

/**
 * Derive a safe, filesystem-friendly download filename from an image URL.
 * Strips query/hash, takes the last path segment, sanitises it, and ensures an
 * image-ish extension. data: URIs become image-NNN.<subtype>.
 * @param {string} url
 * @param {number} [index] zero-based position, used for stable fallback names
 * @returns {string}
 */
export function filenameFromUrl(url, index = 0) {
  const ordinal = String(index + 1).padStart(3, '0');
  let name = '';
  try {
    const u = new URL(url);
    if (u.protocol === 'data:') {
      const m = /^data:image\/([a-z0-9.+-]+)/i.exec(url);
      const ext = m ? m[1].toLowerCase().replace('jpeg', 'jpg').replace(/[^a-z0-9]/g, '') : 'png';
      return `image-${ordinal}.${ext || 'png'}`;
    }
    name = decodeURIComponent(u.pathname.split('/').pop() || '');
  } catch (e) {
    name = (url || '').split(/[?#]/)[0].split('/').pop() || '';
  }
  name = name.replace(/[^\w.\-]+/g, '_').replace(/^[_.]+|_+$/g, '');
  // Require a short, sane extension; otherwise default to .jpg.
  if (!/\.[a-z0-9]{2,5}$/i.test(name)) {
    const stem = name.replace(/\.+$/, '') || `image-${ordinal}`;
    name = `${stem}.jpg`;
  }
  return name;
}

/**
 * Make every filename in a list unique by appending -1, -2, … before the
 * extension on collisions. Case-insensitive (zip/FS may fold case).
 * @param {string[]} names
 * @returns {string[]}
 */
export function uniquifyNames(names) {
  const seen = new Map();
  return names.map((raw) => {
    const key = raw.toLowerCase();
    const n = seen.get(key) || 0;
    seen.set(key, n + 1);
    if (n === 0) return raw;
    const dot = raw.lastIndexOf('.');
    const stem = dot > 0 ? raw.slice(0, dot) : raw;
    const ext = dot > 0 ? raw.slice(dot) : '';
    return `${stem}-${n}${ext}`;
  });
}
