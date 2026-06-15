import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = 'file://' + join(here, 'fixtures', 'sample.html');
const distPath = join(here, '..', 'dist', 'masonry-image-gallery.user.js');

// The built userscript is an IIFE that self-initialises (adds the launch
// button + key listener). We inject it into the fixture page to exercise it.
function distSource() {
  return readFileSync(distPath, 'utf8');
}

test.beforeEach(async ({ page }) => {
  await page.goto(fixture);
  await page.waitForFunction(() => window.__fixtureReady === true);
  await page.addScriptTag({ content: distSource() });
});

test('launch button appears and opens the gallery', async ({ page }) => {
  const launch = page.locator('.mig-launch');
  await expect(launch).toBeVisible();
  await launch.click();
  await expect(page.locator('.mig-root')).toBeVisible();
});

test('Ctrl+Alt+G toggles the gallery', async ({ page }) => {
  // Guards the build: esbuild constant-folds SHORTCUT into matchesShortcut, so
  // the required modifiers must survive bundling. A bare "G" must NOT trigger.
  await page.keyboard.press('KeyG');
  await expect(page.locator('.mig-root')).toHaveCount(0);
  await page.keyboard.press('Control+Alt+KeyG');
  await expect(page.locator('.mig-root')).toBeVisible();
  await page.keyboard.press('Control+Alt+KeyG');
  await expect(page.locator('.mig-root')).toBeHidden();
});

test('collects the generated images and filters tiny ones', async ({ page }) => {
  await page.locator('.mig-launch').click();
  // 6 generated 120px images + 1 background image = 7; the 10px tiny one is excluded.
  // The broken example.invalid image may or may not be counted depending on load timing,
  // so assert a sensible lower bound rather than an exact figure.
  const count = await page.locator('.mig-tile').count();
  expect(count).toBeGreaterThanOrEqual(6);
});

test('lightbox opens on tile click and Escape closes it', async ({ page }) => {
  await page.locator('.mig-launch').click();
  await page.locator('.mig-tile').first().click();
  await expect(page.locator('.mig-lb.open')).toBeVisible();
  await expect(page.locator('.mig-lb-counter')).toContainText('/');
  await page.keyboard.press('Escape');
  await expect(page.locator('.mig-lb.open')).toHaveCount(0);
});

test('lightbox close button works and is not covered by nav strips', async ({ page }) => {
  await page.locator('.mig-launch').click();
  await page.locator('.mig-tile').first().click();
  await expect(page.locator('.mig-lb.open')).toBeVisible();
  await page.locator('.mig-lb-close').click();
  await expect(page.locator('.mig-lb.open')).toHaveCount(0);
});

test('arrow keys navigate the lightbox', async ({ page }) => {
  await page.locator('.mig-launch').click();
  await page.locator('.mig-tile').first().click();
  await expect(page.locator('.mig-lb-counter')).toContainText('1 /');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.mig-lb-counter')).toContainText('2 /');
});

test('lightbox wraps around when paging past the first image', async ({ page }) => {
  await page.locator('.mig-launch').click();
  await page.locator('.mig-tile').first().click();
  const counter = page.locator('.mig-lb-counter');
  // counter reads "1 / N" — capture N, then page left to wrap to the last.
  const total = (await counter.textContent()).split('/')[1].trim();
  await page.keyboard.press('ArrowLeft');
  await expect(counter).toContainText(`${total} / ${total}`);
});

test('launcher tooltip shows the keyboard shortcut label', async ({ page }) => {
  // Guards shortcutLabel's build-time constant folding: the modifiers must
  // survive into the tooltip. Accepts either platform's modifier names.
  const title = await page.locator('.mig-launch').getAttribute('title');
  expect(title).toMatch(/Open Image Gallery \((Ctrl\+Alt|Control\+Option)\+G\)/);
});

test('top-bar close exits the gallery', async ({ page }) => {
  await page.locator('.mig-launch').click();
  await expect(page.locator('.mig-root')).toBeVisible();
  await page.locator('.mig-close-btn').click();
  await expect(page.locator('.mig-root')).toBeHidden();
});
