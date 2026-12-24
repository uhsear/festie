/**
 * How the vaul sheets move and leave. The rules in animations.css beat vaul's injected style by one attribute and lean
 * on its internal data attributes, so a vaul upgrade can switch them off. Only a real browser shows that.
 */
import type { Page } from '@playwright/test';

import { test, expect } from './fixtures.js';

const SHEET = '[data-vaul-drawer]';
const WINDOW = { width: 390, height: 844 };
const EXIT_MS = 200;

const topOf = (page: Page) => page.locator(SHEET).evaluate((el) => Math.round(el.getBoundingClientRect().top));

async function openSet(page: Page, baseUrl: string, artist: string) {
  await page.goto(`${baseUrl}/`);
  const opener = page.getByRole('button', { name: new RegExp(`^${artist} — `) });
  await opener.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator(SHEET)).toBeVisible();
  // vaul ignores a drag in the first 500 ms after it opens.
  await page.waitForTimeout(800);
}

// The sheet's top edge in every painted frame from now on.
function recordTops(page: Page) {
  return page.evaluateHandle((selector) => {
    const tops: number[] = [];
    const read = () => {
      const sheet = document.querySelector(selector);
      if (sheet) tops.push(Math.round(sheet.getBoundingClientRect().top));
      requestAnimationFrame(read);
    };
    read();
    return tops;
  }, SHEET);
}

const expectNeverUp = (tops: number[]) => expect(tops).toEqual([...tops].sort((a, b) => a - b));

// Stops the next exit of the sheet and its scrim 60 ms in, so that a slow machine still taps during the exit.
// The list gets one entry for the sheet: how long its exit takes, and where its top edge is at the end.
function holdExit(page: Page) {
  return page.evaluateHandle((selector) => {
    const exits: { ms: number; endTop: number }[] = [];
    document.addEventListener('animationstart', (event) => {
      const el = event.target as HTMLElement;
      if (el.dataset.state !== 'closed' || !el.matches(`${selector}, [data-vaul-overlay]`)) return;
      const exit = el.getAnimations().find((a) => a instanceof CSSAnimation && a.animationName === event.animationName)!;
      const ms = Number(exit.effect!.getTiming().duration);
      exit.pause();
      exit.currentTime = ms;
      if (el.matches(selector)) exits.push({ ms, endTop: Math.round(el.getBoundingClientRect().top) });
      exit.currentTime = 60;
    });
    return exits;
  }, SHEET);
}

// Drags the sheet down by its top edge, left of the grabber button.
async function dragDown(page: Page, distance: number, stepMs: number) {
  const top = await topOf(page);
  await page.mouse.move(60, top + 24);
  await page.mouse.down();
  for (let moved = 20; moved <= distance; moved += 20) {
    await page.mouse.move(60, top + 24 + moved);
    await page.waitForTimeout(stepMs);
  }
  await page.mouse.up();
}

test.describe('set panel on a phone', () => {
  test.use({ viewport: WINDOW });

  test('a day tab tapped while the panel leaves selects the day', async ({ app, page }) => {
    await openSet(page, app.baseUrl, 'Alpha');
    const saturday = page.locator('.day-tab-underline').nth(1);
    const box = (await saturday.boundingBox())!;
    const exits = await holdExit(page);
    await page.getByRole('button', { name: 'Close detail panel' }).click();
    await expect.poll(() => exits.jsonValue()).toEqual([{ ms: EXIT_MS, endTop: WINDOW.height }]);

    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(saturday).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator(`${SHEET}[data-state="closed"]`)).toHaveCount(1);
  });

  test('another card tapped while the panel leaves opens that set with focus inside', async ({ app, page }) => {
    await openSet(page, app.baseUrl, 'Alpha');
    const card = (await page.locator('[data-testid="set-card"][data-artist="Beta"]').boundingBox())!;
    const exits = await holdExit(page);
    await page.getByRole('button', { name: 'Close detail panel' }).click();
    await expect.poll(async () => (await exits.jsonValue()).length).toBe(1);

    // The corner of the card: its name and its pick button do other things.
    await page.mouse.click(card.x + card.width - 14, card.y + 16);
    const panel = page.locator(`${SHEET}[data-state="open"]`);
    await expect(panel.getByRole('heading', { name: 'Beta' }).first()).toBeAttached();
    await expect(page.locator(SHEET)).toHaveCount(1);
    await expect(panel.locator(':focus')).toHaveCount(1);
  });

  test('a flick closes the panel and its top edge never moves up', async ({ app, page }) => {
    await openSet(page, app.baseUrl, 'Alpha');
    const tops = await recordTops(page);
    // vaul makes the scrim clear in one step at the end of a flick, so read the first frame of its fade.
    const scrim = await page.evaluateHandle(() => {
      const opacities: string[] = [];
      document.addEventListener('animationstart', (event) => {
        const el = event.target as HTMLElement;
        if (!el.matches('[data-vaul-overlay][data-state="closed"]')) return;
        for (const fade of el.getAnimations()) if (fade instanceof CSSAnimation) fade.currentTime = 0;
        opacities.push(getComputedStyle(el).opacity);
      });
      return opacities;
    });
    await dragDown(page, 160, 4);
    await expect(page.locator(SHEET)).toHaveCount(0);
    expect(await scrim.jsonValue()).toEqual(['1']);

    const seen = await tops.jsonValue();
    expectNeverUp(seen);
    // The last frames are the slide, not the drag.
    expect(seen.at(-1)).toBeGreaterThan(seen[0]! + 200);
  });

  test('a short slow drag springs back and a slow drag to the bottom closes', async ({ app, page }) => {
    await openSet(page, app.baseUrl, 'Alpha');
    const half = await topOf(page);
    await dragDown(page, 100, 80);
    await expect.poll(() => topOf(page)).toBe(half);
    await expect(page.locator(`${SHEET}[data-state="open"]`)).toHaveCount(1);

    // Let go this low, vaul's own exit first moves back towards half height.
    await page.waitForTimeout(600);
    const tops = await recordTops(page);
    await dragDown(page, 340, 80);
    await expect(page.locator(SHEET)).toHaveCount(0);
    expectNeverUp(await tops.jsonValue());
  });

  test('moving to another set keeps the top edge where it is', async ({ app, page }) => {
    await openSet(page, app.baseUrl, 'Alpha');
    const half = await topOf(page);
    await page.getByRole('button', { name: 'Expand set details' }).click();
    await page.waitForTimeout(800);
    const full = await topOf(page);
    expect(full).toBeLessThan(half);

    const tops = await recordTops(page);
    await page.locator(SHEET).getByRole('button', { name: /Gamma.*Open this set/ }).click();
    await expect(page.locator(SHEET).getByRole('heading', { name: 'Gamma' }).first()).toBeAttached();
    await page.waitForTimeout(800);
    expect([...new Set(await tops.jsonValue())]).toEqual([full]);
  });
});

test.describe('shared sheet on a laptop', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('opens and closes in place, as a dialog', async ({ app, page }) => {
    await page.goto(`${app.baseUrl}/`);
    const name = page.locator('[data-testid="set-card"][data-artist="Alpha"] .artist-name-btn');
    await expect(name).toBeVisible();
    const tops = await recordTops(page);
    await name.click();
    await expect(page.locator(SHEET)).toBeVisible();
    await page.waitForTimeout(800);
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(page.locator(SHEET)).toHaveCount(0);

    // The scale from 0.97 and late content move the edge a little; vaul's slide moves it by the sheet's height.
    const seen = await tops.jsonValue();
    expect(Math.max(...seen) - Math.min(...seen)).toBeLessThan(40);
  });
});
