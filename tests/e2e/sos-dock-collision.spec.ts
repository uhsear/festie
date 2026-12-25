/**
 * FU-P4: the persistent SOS control sits in the tab row and keeps clear of everything that floats near
 * it: toasts, the /grid Now button, and the map's place card and way bar. Each check opens the
 * screen with the control showing and asserts the two boxes do not intersect.
 */
import type { Locator, Page } from '@playwright/test';

import { test, expect, registerViaApi, createCrewViaApi, signIn } from './fixtures.js';

type Box = { x: number; y: number; width: number; height: number };

async function boxOf(locator: Locator): Promise<Box> {
  await expect(locator).toBeVisible();
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  return box!;
}

function intersects(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

async function expectClearOfDock(page: Page, thing: Locator, name: string) {
  const dock = await boxOf(page.getByTestId('sos-control'));
  const box = await boxOf(thing);
  expect(intersects(dock, box), `${name} ${JSON.stringify(box)} overlaps the SOS dock ${JSON.stringify(dock)}`).toBe(false);
}

async function signedInWithCrew(page: Page, app: { baseUrl: string }, prefix: string) {
  const username = `${prefix}_${Date.now()}`;
  await registerViaApi(page.context(), app, username);
  await createCrewViaApi(page.context(), app, `${prefix} crew ${Date.now()}`);
  await signIn(page, app, username);
  await page.emulateMedia({ reducedMotion: 'reduce' });
}

for (const viewport of [
  { name: 'phone', width: 390, height: 844 },
  { name: 'small phone', width: 320, height: 568 },
  { name: 'sideways phone', width: 844, height: 390 },
  { name: 'desktop', width: 1440, height: 900 },
]) {
  test.describe(`SOS dock collisions at ${viewport.name}`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    test('a toast stacks above the dock', async ({ app, page }) => {
      await signedInWithCrew(page, app, 'sostoast');
      await page.goto(`${app.baseUrl}/crew?tab=find`);
      await page.getByRole('switch', { name: 'Lock crew' }).click();
      const toast = page.getByRole('region', { name: 'Notifications' });
      await expectClearOfDock(page, toast, 'the toast');
    });

    test('the /grid Now button stacks above the dock', async ({ app, page }) => {
      // Inside Friday of the fixture festival, so the grid draws its now line and the jump button.
      await page.clock.setFixedTime(new Date('2026-06-05T10:30:00'));
      await signedInWithCrew(page, app, 'sosnow');
      // The dock needs the active crew, which only the crew and map screens load today (a hard load of
      // /grid has no dock). Reach the grid by in-app navigation instead.
      await page.goto(`${app.baseUrl}/crew`);
      await expect(page.getByTestId('sos-control')).toBeVisible();
      await page.getByRole('link', { name: 'Lineup' }).first().click();
      await page.getByRole('navigation', { name: 'Schedule view' }).getByRole('link', { name: 'Grid' }).click();
      await expect(page.getByRole('region', { name: 'Schedule grid' })).toBeVisible();
      const nowButton = page.getByRole('button', { name: /^Jump to now/ });
      await expectClearOfDock(page, nowButton, 'the Now button');
      const now = await boxOf(nowButton);
      const pill = await boxOf(page.getByRole('button', { name: 'Zoom in' }).locator('..'));
      expect(intersects(now, pill), `the Now button ${JSON.stringify(now)} overlaps the zoom pill ${JSON.stringify(pill)}`).toBe(false);
    });

    test('the page area runs down to the tab bar or the window edge, with SOS on screen', async ({ app, page }) => {
      await signedInWithCrew(page, app, 'sospage');
      await page.goto(`${app.baseUrl}/crew`);
      const dock = await boxOf(page.getByTestId('sos-control'));
      expect(dock.width).toBeGreaterThanOrEqual(56);
      expect(dock.height).toBeGreaterThanOrEqual(56);
      expect(dock.x + dock.width).toBeLessThanOrEqual(viewport.width);
      expect(dock.y + dock.height).toBeLessThanOrEqual(viewport.height);
      const area = await boxOf(page.locator('.main-content'));
      const bar = await page.locator('[data-bottom-nav]').boundingBox();
      // Held sideways, the tab bar is a rail on the right: the area ends at the rail and at the window's lower edge.
      const rail = !!bar && bar.height > bar.width;
      expect(rail).toBe(viewport.name === 'sideways phone');
      expect(Math.round(area.x + area.width)).toBe(Math.round(rail ? bar.x : viewport.width));
      expect(Math.round(area.y + area.height)).toBe(Math.round(rail ? viewport.height : (bar?.y ?? viewport.height)));
    });

    test('the map place card and way bar keep out of the dock', async ({ app, page }) => {
      await signedInWithCrew(page, app, 'sosmap');
      await page.goto(`${app.baseUrl}/map`);
      await expect(page.getByRole('region', { name: /map with/i })).toBeVisible();

      await page.getByRole('button', { name: /Main Stage/ }).first().click();
      const showWay = page.getByRole('button', { name: 'Show the way' });
      await expectClearOfDock(page, showWay.locator('xpath=ancestor::div[contains(@class,"absolute")][1]'), 'the place card');

      await showWay.click();
      await expectClearOfDock(page, page.getByRole('button', { name: 'Stop showing the way' }).locator('xpath=ancestor::div[contains(@class,"absolute")][1]'), 'the way bar');
    });
  });
}

for (const [width, height] of [[390, 844], [320, 568], [844, 390], [568, 320]] as const) {
  test(`three failed sends leave Send SOS clear of the toasts at ${width}x${height}`, async ({ app, page }) => {
    await page.setViewportSize({ width, height });
    await signedInWithCrew(page, app, 'sosfail');
    await page.goto(`${app.baseUrl}/crew`);
    await page.getByTestId('sos-control').press('Enter');
    await page.route('**/api/v1/crews/*/sos', (route) => route.abort());
    const send = page.getByRole('dialog', { name: /^Send an SOS to / }).getByRole('button', { name: 'Send SOS' });
    const stack = page.locator('[data-toast-host]');
    for (let attempt = 1; attempt <= 3; attempt++) {
      const failed = page.waitForEvent('requestfailed', (request) => request.url().endsWith('/sos'));
      await send.click();
      await failed;
      // A new try takes the message of the last failed one away, so one message stands.
      await expect(stack.locator('> div')).toHaveCount(1);
      const button = await boxOf(send);
      const toasts = await boxOf(stack);
      expect(intersects(button, toasts), `Send SOS ${JSON.stringify(button)} is under the toasts ${JSON.stringify(toasts)}`).toBe(false);
    }
  });
}

test('an open SOS dialog and its message survive a resize across the desktop breakpoint', async ({ app, page }) => {
  await page.setViewportSize({ width: 820, height: 1180 });
  await signedInWithCrew(page, app, 'sosturn');
  await page.goto(`${app.baseUrl}/crew`);
  await expect(page.locator('[data-bottom-nav]').getByTestId('sos-control')).toBeVisible();
  await page.getByTestId('sos-control').press('Enter');
  const dialog = page.getByRole('dialog', { name: /^Send an SOS to / });
  await dialog.getByRole('textbox').fill('By the main gate');

  for (const [width, slot] of [[1180, 'header'], [820, '[data-bottom-nav]']] as const) {
    await page.setViewportSize({ width, height: 820 });
    await expect(page.locator(slot).getByTestId('sos-control')).toBeVisible();
    await expect(dialog.getByRole('textbox')).toHaveValue('By the main gate');
  }
});

test('the first card of an SOS from a very long name ends above the tab bar at 320px and 200% text', async ({ app, page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await signedInWithCrew(page, app, 'soslong');
  const long = { crewId: 'c', username: 'Maximiliana-Alexandrina von Hohenberg-So', raisedAt: new Date().toISOString(), seenBy: [] };
  await page.route('**/api/v1/crews/*/sos', (route) =>
    route.fulfill({ json: { data: { sos: [{ ...long, userId: 'm' }, { ...long, userId: 'b', username: 'Ben' }].map((s) => ({ ...s, crewId: route.request().url().split('/').at(-2) })) }, error: null } }),
  );
  await page.addInitScript(() => {
    document.addEventListener('readystatechange', () => (document.documentElement.style.fontSize = '200%'));
  });
  await page.goto(`${app.baseUrl}/crew`);
  // The words of the button stand only on the first card, never on the pill that follows.
  const card = page.getByTestId('sos-banner').getByRole('button').filter({ hasText: 'Open Crew' });
  const box = await boxOf(card);
  const bar = await boxOf(page.locator('[data-bottom-nav]'));
  expect(box.height, 'the text is not at 200%').toBeGreaterThan(220);
  expect(box.y + box.height, 'the card runs under the tab bar').toBeLessThanOrEqual(bar.y);
});

test('Connect to download has no ground of its own while there is no signal', async ({ app, page }) => {
  await signedInWithCrew(page, app, 'soschip');
  await page.goto(`${app.baseUrl}/crew`);
  await expect(page.getByTestId('sos-control')).toBeVisible();
  await page.context().setOffline(true);
  const chip = page.getByRole('button', { name: 'Connect to download' });
  await expect(chip).toBeDisabled();
  await expect(chip).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await page.context().setOffline(false);
});

for (const width of [1024, 1279, 1280, 1366]) {
  test(`the header keeps SOS on screen at ${width}px with the install button and the live-updates cue`, async ({ app, page }) => {
    await page.setViewportSize({ width, height: 768 });
    await signedInWithCrew(page, app, 'soshead');
    // No live socket, so the cue shows after its short delay.
    await page.routeWebSocket(/\/socket\.io\//, (ws) => ws.close());
    await page.goto(`${app.baseUrl}/crew`);
    await expect(page.getByTestId('sos-control')).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event('beforeinstallprompt')));
    const header = page.locator('#app > header');
    await expect(header.getByTestId('install-app-btn')).toBeVisible();
    await expect(header.getByRole('status').first()).toContainText('Live updates paused', { timeout: 15_000 });

    const nav = await boxOf(header.getByRole('navigation', { name: 'Main navigation' }));
    const bell = await boxOf(header.getByRole('link', { name: /^Inbox/ }));
    const dock = await boxOf(page.getByTestId('sos-control'));
    expect(nav.x + nav.width, 'the tabs run under the bell').toBeLessThanOrEqual(bell.x);
    expect(dock.x + dock.width).toBeLessThanOrEqual(width);
    expect((await boxOf(header)).height).toBeLessThanOrEqual(80);
    expect((await boxOf(header.getByTestId('install-app-btn'))).height, 'the install label wraps').toBeLessThanOrEqual(45);
    expect(await header.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  });
}
