import { API_HEADERS, test, expect, createCrewViaApi, registerViaApi, signIn } from './fixtures.js';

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

test('money, a poll and a meeting point show again after a reload that lost the saved lists', async ({ app, page }) => {
  const username = `rows_${Date.now()}`;
  await registerViaApi(page.context(), app, username);
  const crew = await createCrewViaApi(page.context(), app, `Rows Crew ${Date.now()}`);
  await signIn(page, app, username);
  await page.goto(`${app.baseUrl}/crew?tab=money`);
  await page.getByRole('button', { name: 'Add expense', exact: true }).click();
  // Without the saved currency, the money list stays hidden offline.
  await expect.poll(() => page.evaluate(() => localStorage.getItem('festie-rq-cache'))).toContain('expense-balances');
  await page.getByLabel('Description').fill('Fuel');
  await page.getByLabel('Amount').fill('33.25');
  await page.context().setOffline(true);
  await page.getByRole('button', { name: 'Add expense', exact: true }).click();
  await expect(page.getByText('Not sent yet')).toBeVisible();

  // A page can close before it saves its lists, so the saved ones lack the rows. Other writes can wait too.
  await page.route('**/api/**', (route) => route.abort('internetdisconnected'));
  await page.addInitScript((crewId) => {
    if (localStorage.getItem('test-added')) return;
    localStorage.setItem('test-added', '1');
    const saved = JSON.parse(localStorage.getItem('festie-rq-cache') ?? '{}');
    for (const query of saved.clientState.queries) {
      if (query.queryKey[0] === 'expenses') query.state.data = [];
    }
    localStorage.setItem('festie-rq-cache', JSON.stringify(saved));
    const wait = (kind: string, body: object, i: number) => ({
      clientId: `POST:/crews/${crewId}/${kind}:test`, idempotencyKey: `test-${kind}`, type: 'api', url: `/crews/${crewId}/${kind}`, method: 'POST', body, status: 'pending', retries: 0, createdAt: Date.now() + i,
    });
    localStorage.setItem('festie-offline-queue', JSON.stringify([
      wait('polls', { question: 'Which gate?', options: ['North', 'South'], multiAnswer: false }, 0),
      wait('meeting-points', { label: 'Big tree', location: 'Field', type: 'during' }, 1),
    ]));
  }, crew.id);
  await page.context().setOffline(false);
  await page.reload();
  await expect(page.getByText('Fuel', { exact: true })).toHaveCount(1);
  await expect(page.getByText('Not sent yet')).toBeVisible();
  await page.goto(`${app.baseUrl}/crew?tab=plan`);
  await expect(page.getByText('Which gate?')).toHaveCount(1);
  await page.goto(`${app.baseUrl}/crew?tab=find`);
  await expect(page.getByText('Big tree', { exact: true })).toHaveCount(1);

  await page.unroute('**/api/**');
  await page.goto(`${app.baseUrl}/crew?tab=money`);
  await expect(page.getByText('Not sent yet')).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByText('Fuel', { exact: true })).toHaveCount(1);
  // The poll and the meeting point go out after the expense, so they can still be on their way.
  const counts = () =>
    Promise.all(
      ['expenses', 'polls', 'meeting-points'].map(async (kind) => {
        const res = await page.context().request.get(`${app.baseUrl}/api/v1/crews/${crew.id}/${kind}`);
        const { data } = (await res.json()) as { data: unknown[] | Record<string, unknown[]> };
        return (Array.isArray(data) ? data : Object.values(data)[0]!).length;
      }),
    );
  await expect.poll(counts).toEqual([1, 1, 1]);
});

for (const where of ['here', 'on another device']) test(`an expense that the server saved shows once when its answer is lost, and stays removed ${where}`, async ({ app, page }) => {
  const username = `lost_${Date.now()}`;
  await registerViaApi(page.context(), app, username);
  const crew = await createCrewViaApi(page.context(), app, `Lost Crew ${Date.now()}`);
  await signIn(page, app, username);
  const expensesUrl = `**/api/v1/crews/${crew.id}/expenses`;
  const onServer = async () => {
    const res = await page.context().request.get(`${app.baseUrl}/api/v1/crews/${crew.id}/expenses`);
    return ((await res.json()) as { data: { id: string }[] }).data.map((e) => e.id);
  };
  await page.goto(`${app.baseUrl}/crew?tab=money`);
  await page.getByRole('button', { name: 'Add expense', exact: true }).click();
  await page.getByLabel('Description').fill('Fuel');
  await page.getByLabel('Amount').fill('10');
  let lost = 0;
  await page.route(expensesUrl, async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    await route.fetch();
    lost++;
    return route.abort('internetdisconnected');
  });
  await page.getByRole('button', { name: 'Add expense', exact: true }).click();
  await expect.poll(() => lost).toBeGreaterThan(0);
  const [id] = await onServer();
  expect(id).toBeTruthy();

  for (const when of ['read', 'reload']) {
    if (when === 'reload') await page.reload();
    else await page.goto(`${app.baseUrl}/crew?tab=money`);
    await expect(page.getByText('has spent $10.00 so far.')).toBeVisible();
    await expect(page.getByText('Fuel', { exact: true })).toHaveCount(1);
    await expect(page.getByText('Not sent yet')).toHaveCount(0);
  }

  if (where === 'here') {
    // This removal waits behind the create, which has no answer yet.
    await page.getByText('Fuel', { exact: true }).click();
    await page.getByRole('button', { name: 'Remove expense: Fuel' }).click();
    await page.getByRole('dialog', { name: 'Remove expense' }).getByRole('button', { name: 'Remove', exact: true }).click();
  } else {
    const res = await page.context().request.delete(`${app.baseUrl}/api/v1/crews/${crew.id}/expenses/${id}`, { headers: API_HEADERS });
    expect(res.ok()).toBe(true);
  }
  await expect(page.getByText('Fuel', { exact: true })).toHaveCount(0);

  // The queue sends it once more. The old key brings the old answer, so the server makes no new one.
  await page.unrouteAll({ behavior: 'wait' });
  const answered = page.waitForResponse((res) => res.request().method() === 'POST' && res.url().endsWith(`/crews/${crew.id}/expenses`));
  await page.reload();
  expect((await answered).status()).toBe(201);
  await expect.poll(onServer).toEqual([]);
  await expect(page.getByText('Nothing spent yet.').or(page.getByRole('heading', { name: 'All settled up' })).first()).toBeVisible();
  await expect(page.getByText('Fuel', { exact: true })).toHaveCount(0);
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
