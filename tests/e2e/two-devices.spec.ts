import type { Browser, BrowserContext, Page } from '@playwright/test';

import { DEFAULT_PASSWORD, expect, joinFestivalViaApi, openUserContext, registerViaApi, test } from './fixtures.js';

// One person signed in on a computer (the `page` fixture) and on a phone (a second browser context).
const HEADERS = { 'x-festie-request': '1' };

async function openPhone(browser: Browser, app: { baseUrl: string }, username: string) {
  const context = await openUserContext(browser);
  const res = await context.request.post(`${app.baseUrl}/api/v1/auth/login`, { headers: HEADERS, data: { username, password: DEFAULT_PASSWORD } });
  expect(res.ok(), `login failed (${res.status()})`).toBe(true);
  return context;
}

/** Joins fest-1 when the person has not yet, then picks one set, as the phone does. */
async function joinAndPick(phone: BrowserContext, app: { baseUrl: string }, setId: string) {
  const join = await phone.request.post(`${app.baseUrl}/api/v1/profiles`, { headers: HEADERS, data: { festivalId: 'fest-1' } });
  const { data: profile } = (await join.json()) as { data: { id: string } };
  const pick = await phone.request.put(`${app.baseUrl}/api/v1/profiles/${profile.id}`, { headers: HEADERS, data: { pickDeltas: { [setId]: 'must' } } });
  expect(pick.ok()).toBe(true);
}

async function openNote(page: Page, app: { baseUrl: string }) {
  await page.goto(`${app.baseUrl}/set/set-a`);
  await page.getByRole('button', { name: /Add a note|Note added/ }).click();
  const note = page.getByRole('textbox', { name: 'Your note' });
  await expect(note).toBeVisible();
  return note;
}

test('the first pick on the phone shows on a computer that is already open', async ({ app, page, browser }) => {
  const username = `twodev_${Date.now()}`;
  await registerViaApi(page.context(), app, username);
  await page.goto(`${app.baseUrl}/picks`);
  await expect(page.getByText('No picks yet').first()).toBeVisible();
  // Longer than the 5 s after which the server used to drop a person without a festival profile.
  await page.waitForTimeout(6_000);

  const phone = await openPhone(browser, app, username);
  await joinAndPick(phone, app, 'set-a');

  await expect(page.getByText('Alpha').first()).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText('No picks yet')).toHaveCount(0);
  await phone.close();
});

test('a pick on the phone shows on a computer whose guest signed in without a reload', async ({ app, page, browser }) => {
  const username = `twoguest_${Date.now()}`;
  const phone = await openUserContext(browser);
  await registerViaApi(phone, app, username);
  await joinAndPick(phone, app, 'set-a');
  const mustSee = (artist: string) => page.locator(`[data-testid="set-card"][data-artist="${artist}"] button[aria-pressed="true"][aria-label^="Must See"]`);

  // The server refuses the guest's connection before the sign-in.
  const refused = page.waitForEvent('websocket', (ws) => new URL(ws.url()).pathname.startsWith('/socket.io/')).then((ws) => ws.waitForEvent('close'));
  await page.goto(`${app.baseUrl}/cards`);
  await expect(page.locator('[data-testid="set-card"][data-artist="Beta"]')).toBeVisible();
  await refused;
  await page.locator('a[href*="/login"]:visible').first().click();
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password', { exact: true }).fill(DEFAULT_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  // The profile has loaded, so only a live event can bring the next pick.
  await expect(mustSee('Alpha')).toBeVisible();
  await page.waitForTimeout(2_000);

  await joinAndPick(phone, app, 'set-b');
  await expect(mustSee('Beta')).toBeVisible({ timeout: 10_000 });
  await phone.close();
});

test('a note changed on two devices keeps both texts, and an open one follows the other device', async ({ app, page, browser }) => {
  const username = `twonote_${Date.now()}`;
  await registerViaApi(page.context(), app, username);
  await joinFestivalViaApi(page.context(), app, 'fest-1');
  const context = await openPhone(browser, app, username);
  const phonePage = await context.newPage();

  const phone = await openNote(phonePage, app);
  const stored = async () => {
    const res = await context.request.get(`${app.baseUrl}/api/v1/profiles/fest-1`);
    const { data } = (await res.json()) as { data: { notes?: Record<string, string> }[] };
    return data[0]?.notes?.['set-a'];
  };
  await phone.fill('one');
  await expect.poll(stored).toBe('one');
  const computer = await openNote(page, app);
  await expect(computer).toHaveValue('one');

  await phone.fill('one. Meet Sam at 7:45');
  await expect(computer).toHaveValue('one. Meet Sam at 7:45', { timeout: 10_000 });

  // The computer misses the next change, so its owner types over the older text.
  await page.routeWebSocket(/socket\.io/, () => {});
  await page.route(/\/socket\.io\//, (route) => route.abort());
  await openNote(page, app);
  await expect(computer).toHaveValue('one. Meet Sam at 7:45');
  await phone.fill('one. Meet Sam at 7:45, bring the tent key');
  await expect.poll(stored).toBe('one. Meet Sam at 7:45, bring the tent key');
  await phonePage.waitForTimeout(1_000);
  await expect(computer).toHaveValue('one. Meet Sam at 7:45');
  await computer.fill('one. Meet Sam at 7:45 two');

  const both = 'one. Meet Sam at 7:45, bring the tent key\n\none. Meet Sam at 7:45 two';
  await expect(page.getByText('This note also changed on another device, so both texts are kept.')).toBeVisible();
  await expect(computer).toHaveValue(both);
  expect(await stored()).toBe(both);
  await expect(phone).toHaveValue(both, { timeout: 10_000 });
  await context.close();
});
