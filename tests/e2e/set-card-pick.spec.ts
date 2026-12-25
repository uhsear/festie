import type { Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

import { test, expect, FIXTURE_NOW, joinFestivalViaApi, registerViaApi } from './fixtures.js';

async function openSchedule(page: Page, app: { baseUrl: string }) {
  await registerViaApi(page.context(), app, `setcard_${Date.now()}`);
  await joinFestivalViaApi(page.context(), app, 'fest-1');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.setFixedTime(FIXTURE_NOW);
  await page.goto(`${app.baseUrl}/cards`);
  await expect(page.locator('[data-testid="set-card"][data-artist="Alpha"]')).toBeVisible();
}

test.describe('set card pick control, touch at 390 by 844', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('sets Must in two taps', async ({ app, page }) => {
    await openSchedule(page, app);
    const card = page.locator('[data-testid="set-card"][data-artist="Alpha"]');
    await card.getByRole('button', { name: /^Pick Alpha/ }).tap();
    await card.getByRole('button', { name: /^Must See: Alpha/ }).tap();
    await expect(card.getByRole('button', { name: /^Must See: Alpha.*Change priority/ })).toBeVisible();
    await expect(card.getByRole('button', { name: /^Maybe: Alpha/ })).toHaveCount(0);
  });

  test('opens the set from the space beside Pick, and Pick itself does not', async ({ app, page }) => {
    await openSchedule(page, app);
    const card = page.locator('[data-testid="set-card"][data-artist="Alpha"]');
    const pick = card.getByRole('button', { name: /^Pick Alpha/ });
    const sheet = page.getByRole('button', { name: 'Close detail panel' });
    await pick.tap();
    await expect(card.getByRole('button', { name: /^Must See: Alpha/ })).toBeVisible();
    await expect(sheet).toHaveCount(0);

    await page.reload();
    await pick.scrollIntoViewIfNeeded();
    const cardBox = (await card.boundingBox())!;
    const pickBox = (await pick.boundingBox())!;
    await page.touchscreen.tap(cardBox.x + cardBox.width - 24, pickBox.y + pickBox.height / 2);
    await expect(sheet).toBeVisible();
  });
});

// A 390px phone at 200% text: the open three wrap to three lines, so closing them moves the page.
test.describe('set card pick control, touch at 200% text', () => {
  test.use({ viewport: { width: 195, height: 422 }, hasTouch: true });

  test('a tap on Pick of the next card opens its three, and a tap on the page closes them', async ({ app, page }) => {
    await openSchedule(page, app);
    const three = (artist: string) => page.getByRole('group', { name: `Priority for ${artist}` });
    await page.getByRole('button', { name: 'Pick Alpha' }).tap();
    await expect(three('Alpha')).toBeVisible();

    await page.getByRole('button', { name: 'Pick Beta' }).tap();
    await expect(three('Beta')).toBeVisible();
    await expect(three('Alpha')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Close detail panel' })).toHaveCount(0);

    // The page's edge, beside the cards: nothing there takes a tap itself.
    const box = (await three('Beta').boundingBox())!;
    const y = box.y + box.height / 2;
    expect(await page.evaluate((at) => !document.elementFromPoint(2, at)?.closest('button, a, [data-testid="set-card"]'), y)).toBe(true);
    await page.touchscreen.tap(2, y);
    await expect(three('Beta')).toHaveCount(0);
  });
});

test.describe('set card pick control, mouse at 1440 by 900', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('a click on Pick that lands on the just-revealed Must only opens the trio', async ({ app, page }) => {
    await openSchedule(page, app);
    const card = page.locator('[data-testid="set-card"][data-artist="Alpha"]');
    const must = card.getByRole('button', { name: /^Must See: Alpha/ });
    await card.scrollIntoViewIfNeeded();
    const chip = (await card.locator('.card-pick-hint').boundingBox())!;
    const [x, y] = [chip.x + chip.width / 2, chip.y + chip.height / 2];
    await page.mouse.click(x, y);
    // Clipped to 1px at rest, so the width proves that the trio stays open.
    expect((await card.getByRole('button', { name: /^Maybe: Alpha/ }).boundingBox())!.width).toBeGreaterThan(44);
    await expect(must).toHaveAttribute('aria-pressed', 'false');

    await page.mouse.click(x, y);
    await expect(must).toHaveAttribute('aria-pressed', 'true');
  });
});

test.describe('set card pick control, keyboard at 1440 by 900', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('offers all three picks to a screen reader before hover or focus', async ({ app, page }) => {
    await openSchedule(page, app);
    const card = page.locator('[data-testid="set-card"][data-artist="Alpha"]');
    for (const name of ['Must See', 'Want to See', 'Maybe']) {
      const button = card.getByRole('button', { name: new RegExp(`^${name}: Alpha`) });
      await expect(button).toHaveCount(1);
      // Clipped, so the card still looks compact.
      expect((await button.boundingBox())!.width).toBeLessThanOrEqual(1);
    }
  });

  test('sets each priority in one step after focus, and axe passes', async ({ app, page }) => {
    await openSchedule(page, app);
    const card = page.locator('[data-testid="set-card"][data-artist="Alpha"]');
    // A keyboard user tabs into the card first: focus inside it reveals the trio.
    await card.getByRole('button', { name: /^Alpha — / }).focus();
    for (const name of ['Must See', 'Want to See', 'Maybe']) {
      const button = card.getByRole('button', { name: new RegExp(`^${name}: Alpha`) });
      await button.focus();
      await expect(button).toBeVisible();
      // The card ignores a press while the previous pick is still saving.
      await expect(button).not.toHaveAttribute('aria-disabled', 'true');
      await page.keyboard.press('Enter');
      await expect(button).toHaveAttribute('aria-pressed', 'true');
    }
    const results = await new AxeBuilder({ page }).include('[data-testid="set-card"]').analyze();
    expect(results.violations).toEqual([]);
  });
});
