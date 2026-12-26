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

/** The largest part of a control that a finger can reach, over every scroll position of the dialog. Measured on its two middle lines, because the corners are round. */
function reach(control: Locator) {
  return control.evaluate((el) => {
    const card = el.closest('[role="dialog"]')!;
    let best = 0;
    for (let top = 0; ; top += 10) {
      card.scrollTop = top;
      const box = el.getBoundingClientRect();
      const spots = Array.from({ length: 19 }, (_, i) => (i + 1) / 20).flatMap((at) => [[at, 0.5], [0.5, at]] as const);
      const seen = spots.filter(([x, y]) => el.contains(document.elementFromPoint(box.x + box.width * x, box.y + box.height * y)));
      best = Math.max(best, seen.length / spots.length);
      if (top >= card.scrollHeight - card.clientHeight) return best;
    }
  });
}

/** The person set the text of the browser to twice its size. */
const doubleText = (page: Page) => page.addStyleTag({ content: 'html { font-size: 200% !important; }' });

// The last two are page zoom: a 390px phone at 200% and a desktop at 400%.
for (const [width, height, text] of [[320, 568, 200], [360, 740, 200], [390, 844, 200], [568, 320, 200], [195, 422, 100], [320, 256, 100]] as const) {
  test(`the SOS question keeps its message, Cancel and Send in reach at ${width}x${height} with ${text}% text`, async ({ app, page }) => {
    await openCrew(page, app, 'sosbig', [width, height]);
    await page.goto(`${app.baseUrl}/crew`);
    if (text === 200) await doubleText(page);
    const sos = page.getByTestId('sos-control');
    const dialog = page.getByRole('dialog', { name: `Send an SOS to ${LONG_NAME}` });
    const controls = [dialog.getByRole('textbox'), dialog.getByRole('button', { name: 'Cancel' }), dialog.getByRole('button', { name: 'Send SOS' })];
    const open = {
      key: () => sos.press('Enter'),
      hold: () => sos.click({ delay: 1500 }),
    };
    for (const way of ['key', 'hold'] as const) {
      await open[way]();
      await expect(dialog).toBeVisible();
      for (const control of controls) expect.soft(await reach(control), `${way}: ${control}`).toBe(1);
      await controls[1]!.click();
      await expect(dialog).toBeHidden();
    }
  });
}

test('a dialog with a long description leaves every row in reach at 320x568 with 200% text', async ({ app, page }) => {
  await openCrew(page, app, 'longdesc', [320, 568]);
  await page.goto(`${app.baseUrl}/cards`);
  const card = page.locator('[data-testid="set-card"][data-artist="Alpha"]');
  await card.getByRole('button', { name: /^Alpha — / }).focus();
  const want = card.getByRole('button', { name: /^Want to See/ });
  await want.click();
  await expect(want).toHaveAttribute('aria-pressed', 'true');
  await page.goto(`${app.baseUrl}/picks`);
  await doubleText(page);
  await page.getByRole('button', { name: 'Share and export' }).click();
  await page.getByRole('button', { name: 'Add to calendar' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add to calendar' });
  await expect(dialog).toBeVisible();
  for (const control of await dialog.getByRole('button').all()) expect.soft(await reach(control), `${control}`).toBe(1);
});

for (const [width, height, text] of [[568, 320, 100], [667, 331, 100], [844, 390, 100], [568, 320, 200], [320, 568, 200]] as const) {
  test(`Done of the Beacon can be tapped at ${width}x${height} with ${text}% text`, async ({ app, page }) => {
    await openCrew(page, app, 'beacon', [width, height]);
    await page.goto(`${app.baseUrl}/crew?tab=find`);
    if (text === 200) await doubleText(page);
    await page.getByRole('button', { name: /^Beacon/ }).press('Enter');
    const beacon = page.getByRole('dialog');
    const done = beacon.getByRole('button', { name: 'Done' });
    await expect(done).toBeVisible();
    // At normal text nobody has to find out that this screen scrolls.
    if (text === 100) await expect(done).toBeInViewport({ ratio: 1 });
    expect(await reach(done)).toBe(1);
    await done.click();
    await expect(beacon).toBeHidden();
  });
}
