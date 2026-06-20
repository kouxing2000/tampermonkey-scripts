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

test('each tile exposes a select checkbox and a download button', async ({ page }) => {
  await page.locator('.mig-launch').click();
  const tile = page.locator('.mig-tile').first();
  await expect(tile.locator('.mig-check')).toHaveCount(1);
  await expect(tile.locator('.mig-dl')).toHaveCount(1);
});

test('selecting a tile enables the batch buttons and updates the count', async ({ page }) => {
  await page.locator('.mig-launch').click();
  await expect(page.locator('.mig-dl-sel')).toBeDisabled();
  await page.locator('.mig-tile').first().locator('.mig-check').check();
  await expect(page.locator('.mig-selcount')).toHaveText('1 selected');
  await expect(page.locator('.mig-dl-sel')).toBeEnabled();
  await expect(page.locator('.mig-dl-zip')).toContainText('ZIP (1)');
});

test('Select all checks every tile', async ({ page }) => {
  await page.locator('.mig-launch').click();
  await page.locator('.mig-tile').first().waitFor();
  await page.locator('.mig-selall-cb').check();
  // Robust against the fixture's broken-image tile self-removing: assert no
  // tile is left unselected rather than pinning a (racy) exact count.
  await expect(page.locator('.mig-tile:not(.mig-sel)')).toHaveCount(0);
  await expect(page.locator('.mig-selcount')).toContainText('selected');
});

test('per-tile download button invokes GM_download with a derived filename', async ({ page }) => {
  await page.evaluate(() => {
    window.GM_download = (o) => {
      window.__lastDownload = { url: o.url, name: o.name };
    };
  });
  await page.locator('.mig-launch').click();
  await page.locator('.mig-tile').first().locator('.mig-dl').click();
  const dl = await page.evaluate(() => window.__lastDownload);
  expect(dl).toBeTruthy();
  expect(dl.name).toMatch(/\.(png|jpe?g|webp|gif)$/i);
});

test('ZIP download bundles selected images into a .zip', async ({ page }) => {
  // Stub the cross-origin fetch so zipping needs no network.
  await page.evaluate(() => {
    window.GM_xmlhttpRequest = (o) => {
      o.onload({ status: 200, response: new Uint8Array([1, 2, 3, 4]).buffer });
    };
  });
  await page.locator('.mig-launch').click();
  await page.locator('.mig-selall-cb').check();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('.mig-dl-zip').click(),
  ]);
  expect(download.suggestedFilename()).toBe('images.zip');
  await expect(page.locator('.mig-status')).toContainText('saved');
});

test('batch "Download" saves every selected image via GM_download', async ({ page }) => {
  // The individual batch path must route through GM_download (staggered) rather
  // than firing N synchronous blob-anchor clicks, which browsers throttle.
  await page.evaluate(() => {
    window.__downloads = [];
    window.GM_download = (o) => window.__downloads.push(o.name);
  });
  await page.locator('.mig-launch').click();
  await page.locator('.mig-selall-cb').check();
  await page.locator('.mig-dl-sel').click();
  // 6 generated images + 1 background = 7; assert a stable lower bound (the
  // fixture's broken-image tile may self-remove, so don't pin an exact count).
  await expect
    .poll(() => page.evaluate(() => (window.__downloads || []).length))
    .toBeGreaterThanOrEqual(6);
});

test('rebinding the shortcut via the top-bar button takes effect immediately', async ({ page }) => {
  await page.locator('.mig-launch').click();
  await expect(page.locator('.mig-root')).toBeVisible();
  // Open the capture overlay and press a new valid combo (Ctrl+Alt+1).
  await page.locator('.mig-kbd-btn').click();
  await expect(page.locator('.mig-capture')).toBeVisible();
  await page.keyboard.press('Control+Alt+Digit1');
  await expect(page.locator('.mig-capture-preview')).toContainText('Saved');
  await expect(page.locator('.mig-capture')).toHaveCount(0); // auto-dismisses
  // The top-bar button shows the live binding so users can see/read it.
  await expect(page.locator('.mig-kbd-label')).toHaveText(/\+1$/);

  // The new combo now toggles; the old default (Ctrl+Alt+G) is inert.
  await page.keyboard.press('Control+Alt+Digit1');
  await expect(page.locator('.mig-root')).toBeHidden();
  await page.keyboard.press('Control+Alt+KeyG');
  await expect(page.locator('.mig-root')).toBeHidden();
  await page.keyboard.press('Control+Alt+Digit1');
  await expect(page.locator('.mig-root')).toBeVisible();

  // Launcher tooltip reflects the new binding.
  await expect(page.locator('.mig-launch')).toHaveAttribute('title', /\+1\)$/);
});

test('reset restores the default shortcut', async ({ page }) => {
  await page.locator('.mig-launch').click();
  // Rebind away from the default first.
  await page.locator('.mig-kbd-btn').click();
  await page.keyboard.press('Control+Alt+Digit1');
  await expect(page.locator('.mig-capture')).toHaveCount(0);
  await expect(page.locator('.mig-kbd-label')).toHaveText(/\+1$/);

  // Reopen the overlay and click "Reset to default".
  await page.locator('.mig-kbd-btn').click();
  await page.locator('.mig-capture-reset').click();
  await expect(page.locator('.mig-capture-preview')).toContainText('Reset');
  await expect(page.locator('.mig-capture')).toHaveCount(0);
  await expect(page.locator('.mig-kbd-label')).toHaveText(/\+G$/);

  // The custom combo is now inert; the default toggles again.
  await page.keyboard.press('Control+Alt+Digit1');
  await expect(page.locator('.mig-root')).toBeVisible();
  await page.keyboard.press('Control+Alt+KeyG');
  await expect(page.locator('.mig-root')).toBeHidden();
});

test('the rebind overlay rejects a bare key and cancels on Escape', async ({ page }) => {
  await page.locator('.mig-launch').click();
  await page.locator('.mig-kbd-btn').click();
  await expect(page.locator('.mig-capture')).toBeVisible();
  // A modifier-less letter would fire while typing, so it is refused...
  await page.keyboard.press('KeyJ');
  await expect(page.locator('.mig-capture-preview')).toContainText('Add');
  await expect(page.locator('.mig-capture')).toBeVisible();
  // ...and bare Escape cancels without changing the binding (gallery stays open).
  await page.keyboard.press('Escape');
  await expect(page.locator('.mig-capture')).toHaveCount(0);
  await expect(page.locator('.mig-root')).toBeVisible();
  await page.keyboard.press('Control+Alt+KeyG'); // default still works
  await expect(page.locator('.mig-root')).toBeHidden();
});

test('lightbox shows a working download button', async ({ page }) => {
  await page.evaluate(() => {
    window.GM_download = (o) => {
      window.__lbDownload = o.name;
    };
  });
  await page.locator('.mig-launch').click();
  await page.locator('.mig-tile').first().click();
  await expect(page.locator('.mig-lb.open')).toBeVisible();
  await page.locator('.mig-lb-dl').click();
  const name = await page.evaluate(() => window.__lbDownload);
  expect(name).toMatch(/\.(png|jpe?g|webp|gif)$/i);
});
