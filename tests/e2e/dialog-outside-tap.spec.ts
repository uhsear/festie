/**
 * base.css sets `pointer-events: auto !important` on a scroll-locked body, so opening a Radix Dialog
 * or a vaul sheet no longer restyles the whole document. That is safe only while the full-viewport
 * overlay still takes every outside tap. These checks hold the modal contract in each engine: an
 * outside tap closes the modal without reaching the BottomNav under it, Escape closes it, focus
 * returns to the opener, and the background stays aria-hidden.
 */
import type { Locator, Page } from '@playwright/test';

import { test, expect, registerViaApi } from './fixtures.js';

// Phone width, so the BottomNav is on screen (it is hidden from lg up).
test.use({ viewport: { width: 390, height: 844 } });

async function centerOf(page: Page, name: string) {
  const link = page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name, exact: true });
  const box = await link.boundingBox();
  expect(box, `${name} link has a box`).not.toBeNull();
  return { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 };
}

// What a tap at this point would hit, as the overlay selector it matches or the tag it landed on.
function hitAt(page: Page, point: { x: number; y: number }, overlay: string) {
  return page.evaluate(
    ({ x, y, sel }) => {
      const el = document.elementFromPoint(x, y);
      return el?.matches(sel) ? 'overlay' : (el?.closest('nav') ? 'nav' : (el?.tagName ?? 'none'));
    },
    { ...point, sel: overlay },
  );
}

// Open from the keyboard: Safari does not focus a button on click, so only a focused opener
// has focus to return to in WebKit.
async function openWithKeyboard(page: Page, opener: Locator) {
  await opener.focus();
  await page.keyboard.press('Enter');
}

// Radix listens for the outside pointerdown from a timer after it mounts, so a tap in the first
// frames can miss it (seen in WebKit). Retrying is safe: until the modal closes, the tap lands on the overlay.
async function tapOutside(page: Page, point: { x: number; y: number }, modal: Locator) {
  await expect(async () => {
    await page.mouse.click(point.x, point.y);
    await expect(modal).toHaveCount(0, { timeout: 1500 });
  }).toPass({ timeout: 10_000 });
}

async function expectModalScrollLockRules(page: Page) {
  const body = await page.evaluate(() => ({
    locked: document.body.hasAttribute('data-scroll-locked'),
    pointerEvents: getComputedStyle(document.body).pointerEvents,
    // Registered with inherits:false, a child of <body> reads the initial value, not the 10px set on <body>.
    childSeesBodyValue: (() => {
      const name = '--removed-body-scroll-bar-size';
      const previous = document.body.style.getPropertyValue(name);
      document.body.style.setProperty(name, '10px');
      const seen = getComputedStyle(document.getElementById('root')!).getPropertyValue(name).trim();
      document.body.style.setProperty(name, previous);
      return seen === '10px';
    })(),
  }));
  expect(body.locked).toBe(true);
  expect(body.pointerEvents).toBe('auto');
  expect(body.childSeesBodyValue).toBe(false);
}

test.describe('modal outside tap with the body pointer-events override', () => {
  let pageErrors: string[] = [];
  test.beforeEach(({ page }) => {
    pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
  });
  test.afterEach(() => {
    expect(pageErrors).toEqual([]);
  });

  test('Dialog: outside tap and Escape close it, focus returns, background is hidden', async ({ app, page }) => {
    await registerViaApi(page.context(), app, `dlgtap_${Date.now()}`);
    await page.goto(`${app.baseUrl}/crew`);
    const opener = page.getByRole('button', { name: 'Create Crew' });
    const dialog = page.getByRole('dialog');
    const picks = await centerOf(page, 'Picks');
    const url = page.url();

    // Outside tap, aimed at the BottomNav link under the overlay.
    await openWithKeyboard(page, opener);
    await expect(dialog).toBeVisible();
    await expectModalScrollLockRules(page);
    await expect(page.getByRole('navigation', { name: 'Primary' })).toHaveCount(0);
    expect(await hitAt(page, picks, '.dialog-overlay')).toBe('overlay');
    await tapOutside(page, picks, dialog);
    expect(page.url()).toBe(url);
    await expect(opener).toBeFocused();
    await expect(page.getByRole('navigation', { name: 'Primary' })).toBeVisible();

    // Escape.
    await openWithKeyboard(page, opener);
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
    expect(page.url()).toBe(url);
  });

  test('vaul sheet: outside tap and Escape close it, focus returns, background is hidden', async ({ app, page }) => {
    await page.goto(`${app.baseUrl}/`);
    const card = page.locator('[data-testid="set-card"][data-artist="Alpha"]');
    await expect(card).toBeVisible();
    const opener = card.getByRole('button', { name: /^Alpha — / });
    const panel = page.locator('[aria-label="Set detail panel"]');
    const url = page.url();

    // The sheet leaves a strip of overlay above it; tap there.
    const strip = { x: 195, y: 8 };
    await openWithKeyboard(page, opener);
    await expect(panel).toBeVisible();
    await expectModalScrollLockRules(page);
    await expect(page.getByRole('navigation', { name: 'Primary' })).toHaveCount(0);
    expect(await hitAt(page, strip, '[data-vaul-overlay]')).toBe('overlay');
    await tapOutside(page, strip, panel);
    expect(page.url()).toBe(url);
    await expect(opener).toBeFocused();
    await expect(page.getByRole('navigation', { name: 'Primary' })).toBeVisible();

    // Escape.
    await openWithKeyboard(page, opener);
    await expect(panel).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(opener).toBeFocused();
    expect(page.url()).toBe(url);
  });
});
