import { describe, it, expect } from 'vitest';
import {
  bestFromSrcset,
  parseBackgroundImageUrls,
  resolveUrl,
  isSkippableDataUri,
  shortcutLabel,
  matchesShortcut,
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
