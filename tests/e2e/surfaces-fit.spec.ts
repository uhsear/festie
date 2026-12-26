/**
 * What a sheet, a question or a menu must keep in view, whatever the window: the whole invite code, because a camera
 * needs all of it at once, Send SOS with the focus, Join crew at large text, and both items of a member's menu. Only a
 * real browser has the layout.
 */
import type { Locator, Page } from '@playwright/test';

import { test, expect, registerViaApi, createCrewViaApi, openUserContext, signIn, API_HEADERS } from './fixtures.js';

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

test('at 200 % text the invite sheet lets a person reach Join crew under a long crew name at 320x568', async ({ app, page, browser }) => {
  const owner = await openUserContext(browser);
  await registerViaApi(owner, app, `invown_${Date.now()}`);
  const crew = await createCrewViaApi(owner, app, WIDEST_NAME.replaceAll(' ', '').slice(0, 49));
  await owner.close();
  await page.setViewportSize({ width: 320, height: 568 });
  const joiner = `invfit_${Date.now()}`;
  await registerViaApi(page.context(), app, joiner);
  await signIn(page, app, joiner);
  await page.goto(`${app.baseUrl}/crew?joinCrew=${crew.inviteCode}`);
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  const join = page.getByRole('dialog').getByRole('button', { name: 'Join crew' });
  await join.scrollIntoViewIfNeeded();
  await expect(join).toBeInViewport({ ratio: 0.9 });
  await join.click();
  await expect(page).toHaveURL(/\/crew\?tab=members/);
});

test('the menu of a member low in the window keeps Report and Block in view', async ({ app, page, browser }) => {
  test.setTimeout(120_000);
  const name = `menufit_${Date.now()}`;
  await registerViaApi(page.context(), app, name);
  const crew = await createCrewViaApi(page.context(), app, 'Night Owls');
  for (let i = 0; i < 3; i++) {
    const friend = await openUserContext(browser);
    await registerViaApi(friend, app, `mf${i}_${Date.now()}`);
    const joined = await friend.request.post(`${app.baseUrl}/api/v1/crews/join`, { headers: API_HEADERS, data: { inviteCode: crew.inviteCode } });
    expect(joined.ok()).toBe(true);
    await friend.close();
  }
  await signIn(page, app, name);
  for (const [width, height, text] of [[320, 568, 100], [667, 375, 100], [390, 844, 200]] as const) {
    await page.setViewportSize({ width, height });
    await page.goto(`${app.baseUrl}/crew?tab=members`);
    await page.evaluate((size) => (document.documentElement.style.fontSize = `${size}%`), text);
    // The scroll area ends at the bottom bar, so this is as low as a finger can find the button.
    const dots = page.getByRole('button', { name: /^Report or block: mf0/ });
    await dots.evaluate((button) => button.scrollIntoView({ block: 'end', behavior: 'instant' }));
    await dots.click();
    for (const item of ['Report', 'Block']) {
      await expect(page.getByRole('menuitem', { name: item })).toBeInViewport({ ratio: 1 });
      await page.getByRole('menuitem', { name: item }).click({ trial: true, timeout: 3000 });
    }
  }
});
