import { test, expect, createCrewViaApi, registerViaApi, signIn } from './fixtures.js';

// An expense created offline survives a reload and is sent exactly once when the network returns.
// The write queue lives in browser storage, and the create reconcilers register when crewStore and
// festivalDataStore evaluate, so this run covers the chunk graph: a build that drops or reorders
// those modules shows up as a lost, duplicated or ghost row here.
// The service worker is blocked, so this exercises the in-page queue, not the worker.

test('an expense created offline survives a reload and drains once', async ({ app, page }) => {
  const username = `reloader_${Date.now()}`;
  await registerViaApi(page.context(), app, username);
  const crew = await createCrewViaApi(page.context(), app, `Reload Crew ${Date.now()}`);
  await signIn(page, app, username);

  const description = `Fuel ${Date.now()}`;
  await page.goto(`${app.baseUrl}/crew?tab=money`);
  await page.getByRole('button', { name: 'Add expense', exact: true }).click();
  await page.getByLabel('Description').fill(description);
  await page.getByLabel('Amount').fill('33.25');

  await page.context().setOffline(true);
  await page.getByRole('button', { name: 'Add expense', exact: true }).click();
  await expect(page.getByText(description)).toBeVisible();
  await expect(page.getByText('Not sent yet')).toBeVisible();

  // Come back online with every API call refused, so the reload cannot drain the queue by accident.
  await page.route('**/api/**', (route) => route.abort('internetdisconnected'));
  await page.context().setOffline(false);
  await page.reload({ waitUntil: 'load' });
  await expect(page.locator('#root .boot-shell')).toHaveCount(0);

  await page.unroute('**/api/**');
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.goto(`${app.baseUrl}/crew?tab=money`);

  await expect
    .poll(
      async () => {
        const res = await page.context().request.get(`${app.baseUrl}/api/v1/crews/${crew.id}/expenses`);
        const { data } = (await res.json()) as { data: { description: string }[] };
        return data.filter((e) => e.description === description).length;
      },
      { timeout: 30_000 },
    )
    .toBe(1);
  await expect(page.getByText('Not sent yet')).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByText(description)).toHaveCount(1);
});
