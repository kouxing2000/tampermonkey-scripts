// ============================================================
//  CONFIG  —  edit these values, nothing else needed
// ============================================================

// DEFAULT keyboard shortcut to open/close the gallery. Users can rebind it at
// runtime without a rebuild — Tampermonkey menu -> "Set gallery shortcut…", or
// the keyboard button in the gallery top bar — and the choice is remembered.
// This value is the fallback used until something is set (or after a saved
// override is cleared).
// Set which modifiers must be held, and the physical key (e.code).
// Mac note: "alt" = Option, "meta" = Command. "code" is the physical
// key so it's unaffected by Option remapping characters on macOS.
// Examples:
//   Control+Option+G  -> { ctrl:true,  alt:true,  shift:false, meta:false, code:'KeyG' }
//   Option+G          -> { ctrl:false, alt:true,  shift:false, meta:false, code:'KeyG' }
//   Cmd+Shift+I       -> { ctrl:false, alt:false, shift:true,  meta:true,  code:'KeyI' }
export const SHORTCUT = { ctrl: true, alt: true, shift: false, meta: false, code: 'KeyG' };

export const MIN_SIZE = 80;             // ignore images smaller than this (px) on either side
export const DEFAULT_COL_WIDTH = 240;   // masonry column width (px)
export const GAP = 12;                  // gap between tiles (px)
export const SHOW_LAUNCH_BUTTON = true; // floating corner button (set false to hide)

// ---- downloads ----
export const ENABLE_DOWNLOAD = true;    // per-tile download button + batch/zip toolbar
export const DOWNLOAD_CONCURRENCY = 5;  // how many images to fetch at once when zipping
export const ZIP_FILENAME = 'images';   // base name for the generated .zip
