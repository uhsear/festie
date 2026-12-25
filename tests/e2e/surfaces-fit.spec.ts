/**
 * What a sheet or a question must keep in view, whatever the window: the whole invite code, because a camera needs all
 * of it at once, and Send SOS with the focus. Only a real browser has the layout.
 */
import type { Locator, Page } from '@playwright/test';

import { test, expect, registerViaApi, createCrewViaApi, signIn } from './fixtures.js';

const LONG_NAME = 'The Extremely Long Crew Name That Fills Fifty Sign';
// 60 signs, the most that a crew name may have, and the widest ones.
const WIDEST_NAME = 'WWWWWWWWW '.repeat(6).trim() + 'W';

async function openCrew(page: Page, app: { baseUrl: string }, prefix: string, [width, height]: readonly [number, number], name = LONG_NAME) {
  await page.setViewportSize({ width, height });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const username = `${prefix}_${Date.now()}`;
  await registerViaApi(page.context(), app, username);
  await createCrewViaApi(page.context(), app, name);
  await signIn(page, app, username);
}

/** How far a box stands out of the part of another one that shows. 0 is wholly in view. */
async function hiddenPart(inner: Locator, outer: Locator) {
  const [a, b] = [(await inner.boundingBox())!, (await outer.boundingBox())!];
  return Math.round(Math.max(b.x - a.x, b.y - a.y, a.x + a.width - b.x - b.width, a.y + a.height - b.y - b.height, 0));
}

for (const [size, atLeast] of [
  [[320, 568], 280],
  [[390, 844], 350],
  [[600, 900], 400],
  [[844, 390], 240],
  [[900, 700], 400],
  [[1000, 600], 400],
  [[1280, 800], 378],
] as const) {
  test(`the whole invite code is in view at ${size.join('x')}`, async ({ app, page }) => {
    await openCrew(page, app, 'qrfit', size);
    await page.goto(`${app.baseUrl}/crew?tab=members`);
    await page.getByRole('button', { name: 'Show QR code' }).click();
    const code = page.getByTestId('invite-qr-code');
    await expect(code).toBeVisible();
    await expect.poll(() => hiddenPart(code, page.locator('[data-sheet-body]'))).toBe(0);
    const box = (await code.boundingBox())!;
    expect(Math.round(box.width)).toBe(Math.round(box.height));
    expect(box.width).toBeGreaterThanOrEqual(atLeast);
  });
}

test('the longest crew name leaves Send SOS in the window at 320x568, with the focus on Cancel', async ({ app, page }) => {
  await openCrew(page, app, 'sosfit', [320, 568], WIDEST_NAME);
  await page.goto(`${app.baseUrl}/crew`);
  await page.getByTestId('sos-control').press('Enter');
  const dialog = page.getByRole('dialog', { name: `Send an SOS to ${WIDEST_NAME}` });
  await expect(dialog.getByRole('button', { name: 'Send SOS' })).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
});

test('a phone held sideways shows the focus of the SOS question, and Tab brings the last row into view', async ({ app, page }) => {
  await openCrew(page, app, 'sosside', [568, 320]);
  await page.goto(`${app.baseUrl}/crew`);
  await page.getByTestId('sos-control').press('Enter');
  const dialog = page.getByRole('dialog', { name: `Send an SOS to ${LONG_NAME}` });
  await expect(dialog).toBeFocused();
  await expect(dialog).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('textbox')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeInViewport({ ratio: 1 });
});
