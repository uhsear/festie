/**
 * A person who stops sharing is gone from the crew's list at once. Without signal nobody can hear that stop, so it goes
 * out when the line is back. Only two real devices on one server show both ends of it.
 */
import type { Browser } from '@playwright/test';
import pg from 'pg';

import { test, expect, registerViaApi, createCrewViaApi, signIn, API_HEADERS } from './fixtures.js';

type App = { baseUrl: string; databaseUrl?: string };

/** The server ends a share by its own clock, so this festival runs today and the devices keep the real time. */
async function festivalToday(app: App) {
  const pool = new pg.Pool({ connectionString: app.databaseUrl });
  try {
    await pool.query("UPDATE festival_days SET date = to_char(now() + (day_index || ' day')::interval, 'YYYY-MM-DD') WHERE festival_id = 'fest-1'");
  } finally {
    await pool.end();
  }
}

async function device(browser: Browser, app: App, name: string) {
  const context = await browser.newContext({
    serviceWorkers: 'block',
    viewport: { width: 390, height: 844 },
    geolocation: { latitude: 28.5, longitude: -81.4, accuracy: 10 },
    permissions: ['geolocation'],
  });
  await context.addInitScript(() => localStorage.setItem('festie_onboarding_completed', 'true'));
  const username = `${name}_${Date.now()}`;
  await registerViaApi(context, app, username);
  return { context, username, page: await context.newPage() };
}

test('a person who stops without signal leaves the list when they are back online', async ({ app, browser, browserName }) => {
  test.skip(browserName === 'webkit', 'this test browser gives no position');
  test.setTimeout(120_000);
  await festivalToday(app);
  const ben = await device(browser, app, 'ben');
  const ana = await device(browser, app, 'ana');
  const crew = await createCrewViaApi(ben.context, app, 'Pair');
  const joined = await ana.context.request.post(`${app.baseUrl}/api/v1/crews/join`, { headers: API_HEADERS, data: { inviteCode: crew.inviteCode } });
  expect(joined.ok(), `joining the crew failed (${joined.status()})`).toBe(true);
  for (const { page, username } of [ben, ana]) {
    await signIn(page, app, username);
    await page.goto(`${app.baseUrl}/crew?tab=find`);
    await expect(page.getByTestId('crew-faces')).toBeVisible();
  }

  const anaForBen = ben.page.getByTestId('crew-faces').getByRole('listitem').filter({ hasText: ana.username });
  await ana.page.getByTestId('live-share-toggle').click();
  await ana.page.getByRole('button', { name: 'Choose how long' }).click();
  await ana.page.getByTestId('live-share-chooser').getByRole('button', { name: /Recommended/ }).click();
  await expect(anaForBen).toContainText(/min walk|Live now/);

  await ana.context.setOffline(true);
  await ana.page.getByTestId('sharing-indicator').getByRole('button', { name: /Stop/ }).click();
  await expect(ana.page.getByTestId('sharing-indicator')).toBeHidden();
  // Nobody can know yet.
  await expect(anaForBen).not.toContainText('No signal yet');
  await ana.context.setOffline(false);
  await expect(anaForBen).toContainText('No signal yet', { timeout: 30_000 });

  await ben.context.close();
  await ana.context.close();
});
