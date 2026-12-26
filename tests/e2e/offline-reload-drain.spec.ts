import { test, expect, createCrewViaApi, registerViaApi, signIn } from './fixtures.js';

// An expense created offline survives a reload and is sent exactly once when the network returns.
// The write queue lives in browser storage, and the create reconcilers register when crewStore and
// festivalDataStore evaluate, so this run covers the chunk graph: a build that drops or reorders
// those modules shows up as a lost, duplicated or ghost row here.
// The service worker is blocked, so this exercises the in-page queue, not the worker.

test('a change survives a reload that comes before the browser database stored it', async ({ app, page }) => {
  const username = `quick_${Date.now()}`;
  await registerViaApi(page.context(), app, username);
  const crew = await createCrewViaApi(page.context(), app, `Quick Crew ${Date.now()}`);
  await signIn(page, app, username);
  await page.goto(`${app.baseUrl}/crew?tab=plan`);
  await expect(page.getByText('Nothing on the list yet')).toBeVisible();

  await page.context().setOffline(true);
  // The database never answers this page, so every reload comes too early. The next page has a normal one.
  await page.evaluate(() => {
    IDBObjectStore.prototype.getAll = () => ({}) as IDBRequest;
  });
  await page.getByRole('button', { name: 'Add packing item' }).click();
  await page.getByLabel('Item', { exact: true }).fill('Lamp');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByText('Lamp', { exact: true })).toBeVisible();
  await page.context().setOffline(false);
  await page.reload();

  const onServer = async () => {
    const res = await page.context().request.get(`${app.baseUrl}/api/v1/crews/${crew.id}/packing`);
    const { data } = (await res.json()) as { data: { items: { label: string }[] } };
    return data.items.map((item) => item.label);
  };
  await expect.poll(onServer).toEqual(['Lamp']);
  // Nothing is left to send a second time.
  await page.reload();
  await expect(page.getByText('Lamp', { exact: true })).toHaveCount(1);
  expect(await onServer()).toEqual(['Lamp']);
});

test('a sign-out in another tab counts and removes a change that never reached the browser database', async ({ app, page }) => {
  const username = `twotabs_${Date.now()}`;
  await registerViaApi(page.context(), app, username);
  const crew = await createCrewViaApi(page.context(), app, `Two Tabs ${Date.now()}`);
  await signIn(page, app, username);
  const other = await page.context().newPage();
  await other.goto(`${app.baseUrl}/cards`);
  await expect(other.getByTestId('profile-badge')).toBeVisible();

  await page.goto(`${app.baseUrl}/crew?tab=plan`);
  await expect(page.getByText('Nothing on the list yet')).toBeVisible();
  await page.context().setOffline(true);
  await page.evaluate(() => {
    IDBObjectStore.prototype.getAll = () => ({}) as IDBRequest;
  });
  await page.getByRole('button', { name: 'Add packing item' }).click();
  await page.getByLabel('Item', { exact: true }).fill('Private note');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByText('Private note', { exact: true })).toBeVisible();
  await page.close();
  // The API stays refused until the sign-out question shows, so this tab cannot send the change first.
  await other.route('**/api/**', (route) => route.abort('internetdisconnected'));
  await other.context().setOffline(false);

  await other.getByTestId('profile-badge').click();
  await other.getByRole('button', { name: 'Sign out' }).click();
  const dialog = other.getByRole('dialog', { name: 'Sign out' });
  await expect(dialog).toContainText('1 unsent change will be lost.');
  await other.unroute('**/api/**');
  const signedOut = other.waitForResponse((res) => res.url().includes('/auth/logout'));
  await dialog.getByRole('button', { name: 'Sign out', exact: true }).click();
  // Its answer clears the cookie, so the sign-in below must come after it.
  await signedOut;
  await expect(other.getByTestId('profile-badge')).toHaveCount(0);
  await expect.poll(() => other.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('festie-offline-unstored:')))).toEqual([]);

  await signIn(other, app, username);
  await other.goto(`${app.baseUrl}/crew?tab=plan`);
  await expect(other.getByText('Nothing on the list yet')).toBeVisible();
  const res = await other.context().request.get(`${app.baseUrl}/api/v1/crews/${crew.id}/packing`);
  expect(((await res.json()) as { data: { items: unknown[] } }).data.items).toEqual([]);
});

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
