/** A check-in timer lives on the server, so a sign-out leaves it running. The question must say so, and offer to end it. */
import type { Page } from '@playwright/test';

import { test, expect, registerViaApi, createCrewViaApi, signIn, API_HEADERS } from './fixtures.js';

async function startTimer(page: Page, app: { baseUrl: string }) {
  const username = `timer_${Date.now()}`;
  await registerViaApi(page.context(), app, username);
  const crew = await createCrewViaApi(page.context(), app, 'Timer crew');
  await signIn(page, app, username);
  const checkin = `${app.baseUrl}/api/v1/crews/${crew.id}/checkin`;
  const started = await page.context().request.post(checkin, { headers: API_HEADERS, data: { minutes: 15 } });
  expect(started.ok(), `the timer did not start (${started.status()})`).toBe(true);
  const running = async () => {
    const res = await page.context().request.get(checkin);
    return ((await res.json()) as { data: { checkin: unknown } }).data.checkin !== null;
  };
  return { username, running };
}

const question = (page: Page) => page.getByRole('dialog', { name: 'Sign out' });

test('the menu warns about a running timer and leaves it alone on Cancel', async ({ app, page }) => {
  const { running } = await startTimer(page, app);
  await page.goto(`${app.baseUrl}/crew`);
  await page.getByTestId('profile-badge').click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(question(page)).toContainText('Your check-in timer keeps running after you sign out.');
  await question(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(question(page)).toBeHidden();
  expect(await running()).toBe(true);
});

test('without signal after a reload, the question says that nobody could check', async ({ app, page }) => {
  await startTimer(page, app);
  // Not the crew page: that one reads the timer, and this device would then know of it.
  await page.goto(`${app.baseUrl}/account`);
  const row = page.getByRole('main').getByRole('button', { name: 'Sign out', exact: true });
  await expect(row).toBeVisible();
  await page.context().setOffline(true);
  await row.click();
  await expect(question(page)).toContainText("We couldn't check if a check-in timer is running.");
  await expect(question(page).getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
});

test('a slow server shows on the row, and the question comes after it', async ({ app, page }) => {
  await startTimer(page, app);
  await page.goto(`${app.baseUrl}/crew`);
  await page.getByTestId('profile-badge').click();
  await page.route('**/checkin', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    await route.continue();
  });
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: /^Sign out.*Working…$/ })).toBeVisible();
  await expect(question(page)).toContainText('Your check-in timer keeps running after you sign out.');
  await expect(page.getByRole('dialog', { name: 'User menu' })).toBeHidden();
  await expect(question(page).locator(':focus')).toHaveCount(1);
});

test('Account ends the timer on request, then signs out', async ({ app, page }) => {
  const { username, running } = await startTimer(page, app);
  await page.goto(`${app.baseUrl}/account`);
  await page.getByRole('main').getByRole('button', { name: 'Sign out', exact: true }).click();
  await question(page).getByRole('button', { name: 'End timer and sign out' }).click();
  await expect(page).toHaveURL(/\/login/);
  await signIn(page, app, username);
  expect(await running()).toBe(false);
});
