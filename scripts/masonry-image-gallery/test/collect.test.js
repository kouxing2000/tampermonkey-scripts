// @vitest-environment jsdom
//
// collect() is DOM-coupled but its URL-selection and de-duplication logic is
// the easiest part to break and is not exercised by the pure core.js tests.
// jsdom has no layout (getBoundingClientRect is all-zero) and never loads
// images (naturalWidth === 0), so size filtering and background-image
// collection can't be asserted here — those are covered by the Playwright e2e.
// What we *can* pin precisely is candidate selection, priority, and dedup.
import { describe, it, expect, beforeEach } from 'vitest';
import { collect } from '../src/gallery.js';

// Use the jsdom document's own origin so absolute test URLs and resolved
// relative URLs share a base (jsdom defaults to http://localhost:3000/).
const BASE = location.origin + '/';
const urls = () => collect().map((o) => o.url);

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('collect() candidate selection', () => {
  it('uses src when no better attribute is present', () => {
    document.body.innerHTML = `<img src="${BASE}a.png">`;
    expect(urls()).toEqual([`${BASE}a.png`]);
  });

  it('prefers a lazy data-src over the placeholder src', () => {
    document.body.innerHTML = `<img src="${BASE}placeholder.png" data-src="${BASE}real.png">`;
    expect(urls()).toEqual([`${BASE}real.png`]);
  });

  it('prefers the widest srcset candidate over src', () => {
    document.body.innerHTML = `<img src="${BASE}small.png" srcset="${BASE}s.png 200w, ${BASE}l.png 800w">`;
    expect(urls()).toEqual([`${BASE}l.png`]);
  });

  it('falls back through the lazy attribute chain (data-original)', () => {
    document.body.innerHTML = `<img data-original="${BASE}orig.png">`;
    expect(urls()).toEqual([`${BASE}orig.png`]);
  });

  it('reads the widest data-srcset when present', () => {
    document.body.innerHTML = `<img data-srcset="${BASE}a.png 100w, ${BASE}b.png 900w">`;
    expect(urls()).toEqual([`${BASE}b.png`]);
  });

  it('collects <source srcset> (e.g. inside <picture>)', () => {
    document.body.innerHTML = `<picture><source srcset="${BASE}p1.png 300w, ${BASE}p2.png 600w"></picture>`;
    expect(urls()).toContain(`${BASE}p2.png`);
  });
});

describe('collect() de-duplication and filtering', () => {
  it('de-duplicates identical resolved URLs', () => {
    document.body.innerHTML = `
      <img src="${BASE}dup.png">
      <img src="${BASE}dup.png">
      <img src="dup.png">`; // relative resolves to the same absolute URL
    expect(urls()).toEqual([`${BASE}dup.png`]);
  });

  it('skips gif and svg data URIs', () => {
    document.body.innerHTML = `
      <img src="data:image/gif;base64,AAAA">
      <img src="data:image/svg+xml;utf8,<svg/>">
      <img src="${BASE}keep.png">`;
    expect(urls()).toEqual([`${BASE}keep.png`]);
  });

  it("ignores the gallery's own UI elements", () => {
    document.body.innerHTML = `
      <div class="mig-root"><img src="${BASE}ours.png"></div>
      <button class="mig-launch"><img src="${BASE}icon.png"></button>
      <img src="${BASE}page.png">`;
    expect(urls()).toEqual([`${BASE}page.png`]);
  });

  it('returns [] when the page has no images', () => {
    document.body.innerHTML = `<p>no images here</p>`;
    expect(urls()).toEqual([]);
  });
});
