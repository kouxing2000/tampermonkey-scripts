import { describe, it, expect } from 'vitest';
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
} from '../src/core.js';

describe('bestFromSrcset', () => {
  it('returns null for empty input', () => {
    expect(bestFromSrcset('')).toBe(null);
    expect(bestFromSrcset(null)).toBe(null);
  });

  it('picks the widest w-descriptor candidate', () => {
    const srcset = 'a.jpg 320w, b.jpg 640w, c.jpg 1280w';
    expect(bestFromSrcset(srcset)).toBe('c.jpg');
  });

  it('picks the highest density x-descriptor candidate', () => {
    const srcset = 'a.jpg 1x, b.jpg 2x, c.jpg 3x';
    expect(bestFromSrcset(srcset)).toBe('c.jpg');
  });

  it('prefers a w-descriptor over an x-descriptor when widths are large', () => {
    // 1280w scores 1280; 3x scores 3000 -> x wins here, documents the heuristic
    const srcset = 'wide.jpg 1280w, dense.jpg 3x';
    expect(bestFromSrcset(srcset)).toBe('dense.jpg');
  });

  it('handles a single bare url', () => {
    expect(bestFromSrcset('only.jpg')).toBe('only.jpg');
  });

  it('ignores empty fragments', () => {
    expect(bestFromSrcset('a.jpg 100w, , b.jpg 200w')).toBe('b.jpg');
  });
});

describe('parseBackgroundImageUrls', () => {
  it('returns [] for none/empty', () => {
    expect(parseBackgroundImageUrls('none')).toEqual([]);
    expect(parseBackgroundImageUrls('')).toEqual([]);
    expect(parseBackgroundImageUrls(null)).toEqual([]);
  });

  it('extracts a single url', () => {
    expect(parseBackgroundImageUrls('url("https://x.com/a.png")')).toEqual([
      'https://x.com/a.png',
    ]);
  });

  it('extracts urls without quotes', () => {
    expect(parseBackgroundImageUrls('url(a.png)')).toEqual(['a.png']);
  });

  it('extracts multiple layered urls', () => {
    const bg = 'url(a.png), url("b.jpg")';
    expect(parseBackgroundImageUrls(bg)).toEqual(['a.png', 'b.jpg']);
  });

  it('ignores gradients with no url', () => {
    expect(parseBackgroundImageUrls('linear-gradient(red, blue)')).toEqual([]);
  });

  it('extracts the url from a mixed gradient + url value', () => {
    const bg = 'linear-gradient(red, blue), url(top.png)';
    expect(parseBackgroundImageUrls(bg)).toEqual(['top.png']);
  });
});

describe('resolveUrl', () => {
  it('resolves a relative url against a base', () => {
    expect(resolveUrl('/img/a.png', 'https://x.com/page')).toBe('https://x.com/img/a.png');
  });

  it('keeps an absolute url', () => {
    expect(resolveUrl('https://y.com/a.png', 'https://x.com/')).toBe('https://y.com/a.png');
  });

  it('returns null for garbage', () => {
    expect(resolveUrl('http://', 'not a base')).toBe(null);
  });
});

describe('isSkippableDataUri', () => {
  it('skips gif and svg data uris', () => {
    expect(isSkippableDataUri('data:image/gif;base64,xxx')).toBe(true);
    expect(isSkippableDataUri('data:image/svg+xml;utf8,<svg/>')).toBe(true);
  });

  it('keeps png/jpeg data uris and normal urls', () => {
    expect(isSkippableDataUri('data:image/png;base64,xxx')).toBe(false);
    expect(isSkippableDataUri('https://x.com/a.jpg')).toBe(false);
    expect(isSkippableDataUri('')).toBe(false);
  });
});

describe('shortcutLabel', () => {
  const sc = { ctrl: true, alt: true, shift: false, meta: false, code: 'KeyG' };

  it('renders mac modifier names', () => {
    expect(shortcutLabel(sc, true)).toBe('Control+Option+G');
  });

  it('renders non-mac modifier names', () => {
    expect(shortcutLabel(sc, false)).toBe('Ctrl+Alt+G');
  });

  it('handles meta and digits', () => {
    const s = { ctrl: false, alt: false, shift: true, meta: true, code: 'Digit1' };
    expect(shortcutLabel(s, true)).toBe('Shift+Command+1');
    expect(shortcutLabel(s, false)).toBe('Shift+Win+1');
  });
});

describe('matchesShortcut', () => {
  const sc = { ctrl: true, alt: true, shift: false, meta: false, code: 'KeyG' };

  it('matches the exact modifier combination', () => {
    const e = { ctrlKey: true, altKey: true, shiftKey: false, metaKey: false, code: 'KeyG' };
    expect(matchesShortcut(e, sc)).toBe(true);
  });

  it('rejects when an extra modifier is held', () => {
    const e = { ctrlKey: true, altKey: true, shiftKey: true, metaKey: false, code: 'KeyG' };
    expect(matchesShortcut(e, sc)).toBe(false);
  });

  it('rejects a different key', () => {
    const e = { ctrlKey: true, altKey: true, shiftKey: false, metaKey: false, code: 'KeyH' };
    expect(matchesShortcut(e, sc)).toBe(false);
  });

  it('rejects when a required modifier is missing', () => {
    const e = { ctrlKey: false, altKey: true, shiftKey: false, metaKey: false, code: 'KeyG' };
    expect(matchesShortcut(e, sc)).toBe(false);
  });
});

describe('isModifierKey', () => {
  it('is true for modifier key codes', () => {
    for (const c of ['ShiftLeft', 'ControlRight', 'AltLeft', 'MetaRight', 'OSLeft']) {
      expect(isModifierKey(c)).toBe(true);
    }
  });
  it('is false for ordinary keys', () => {
    for (const c of ['KeyG', 'Digit1', 'F2', 'Escape', 'Space']) {
      expect(isModifierKey(c)).toBe(false);
    }
  });
});

describe('shortcutFromEvent', () => {
  it('captures the held modifiers and physical key', () => {
    const e = { ctrlKey: true, altKey: false, shiftKey: true, metaKey: false, code: 'KeyI' };
    expect(shortcutFromEvent(e)).toEqual({
      ctrl: true, alt: false, shift: true, meta: false, code: 'KeyI',
    });
  });
  it('coerces missing modifier flags to false', () => {
    expect(shortcutFromEvent({ code: 'F4' })).toEqual({
      ctrl: false, alt: false, shift: false, meta: false, code: 'F4',
    });
  });
});

describe('isValidShortcut', () => {
  const sc = (o) => ({ ctrl: false, alt: false, shift: false, meta: false, ...o });

  it('accepts a letter key with a non-shift modifier', () => {
    expect(isValidShortcut(sc({ ctrl: true, alt: true, code: 'KeyG' }))).toBe(true);
    expect(isValidShortcut(sc({ meta: true, code: 'Digit1' }))).toBe(true);
  });

  it('rejects a bare letter/digit that would fire while typing', () => {
    expect(isValidShortcut(sc({ code: 'KeyG' }))).toBe(false);
    expect(isValidShortcut(sc({ code: 'Digit2' }))).toBe(false);
  });

  it('rejects other bare keys that hijack normal page use', () => {
    // Space scrolls, Enter/Tab drive forms, arrows also clash with lightbox nav.
    for (const code of ['Space', 'Enter', 'Tab', 'ArrowLeft', 'ArrowRight',
      'Backspace', 'Numpad5', 'NumpadEnter', 'Escape', 'Minus']) {
      expect(isValidShortcut(sc({ code }))).toBe(false);
    }
  });

  it('rejects shift-only on a typing key (Shift+G still types "G")', () => {
    expect(isValidShortcut(sc({ shift: true, code: 'KeyG' }))).toBe(false);
  });

  it('accepts the function keys F1–F24 without a modifier', () => {
    for (const code of ['F1', 'F2', 'F9', 'F12', 'F24']) {
      expect(isValidShortcut(sc({ code }))).toBe(true);
    }
  });

  it('still requires a modifier for non-function bare keys, but takes them with one', () => {
    expect(isValidShortcut(sc({ code: 'Space' }))).toBe(false);
    expect(isValidShortcut(sc({ alt: true, code: 'Space' }))).toBe(true);
    expect(isValidShortcut(sc({ ctrl: true, code: 'ArrowLeft' }))).toBe(true);
  });

  it('rejects a modifier key on its own and malformed input', () => {
    expect(isValidShortcut(sc({ ctrl: true, code: 'ControlLeft' }))).toBe(false);
    expect(isValidShortcut(null)).toBe(false);
    expect(isValidShortcut({})).toBe(false);
  });
});

describe('filenameFromUrl', () => {
  it('takes the last path segment', () => {
    expect(filenameFromUrl('https://x.com/a/b/photo.jpg')).toBe('photo.jpg');
  });

  it('strips query and hash', () => {
    expect(filenameFromUrl('https://x.com/pic.png?w=800&v=2#frag')).toBe('pic.png');
  });

  it('decodes percent-encoding and sanitises odd characters', () => {
    expect(filenameFromUrl('https://x.com/my%20photo.jpg')).toBe('my_photo.jpg');
  });

  it('appends .jpg when no sane extension is present', () => {
    expect(filenameFromUrl('https://x.com/download/12345')).toBe('12345.jpg');
  });

  it('uses an ordinal fallback for an empty path', () => {
    expect(filenameFromUrl('https://x.com/', 4)).toBe('image-005.jpg');
  });

  it('names data URIs from their subtype and ordinal', () => {
    expect(filenameFromUrl('data:image/png;base64,AAAA', 0)).toBe('image-001.png');
    expect(filenameFromUrl('data:image/jpeg;base64,AAAA', 2)).toBe('image-003.jpg');
  });
});

describe('uniquifyNames', () => {
  it('leaves distinct names untouched', () => {
    expect(uniquifyNames(['a.jpg', 'b.jpg'])).toEqual(['a.jpg', 'b.jpg']);
  });

  it('suffixes collisions before the extension', () => {
    expect(uniquifyNames(['a.jpg', 'a.jpg', 'a.jpg'])).toEqual(['a.jpg', 'a-1.jpg', 'a-2.jpg']);
  });

  it('treats collisions case-insensitively', () => {
    expect(uniquifyNames(['Photo.PNG', 'photo.png'])).toEqual(['Photo.PNG', 'photo-1.png']);
  });
});
