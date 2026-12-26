import { test, expect, registerViaApi } from './fixtures.js';

// Chunking guard: the production build must mount with no uncaught error on the first-paint routes and
// after a client-side route change. A chunk import cycle or a dropped side-effect import throws at load
// and leaves the static boot shell ("Loading Festie…") on screen while the API still answers 200.
// Never writes. Needs a web build in packages/web/dist (see tests/README.md).

for (const route of ['/', '/login', '/cards']) {
  test(`production build mounts at ${route} with no page errors`, async ({ app, page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));

    await page.goto(`${app.baseUrl}${route}`, { waitUntil: 'load' });

    await expect(page.locator('#root .boot-shell')).toHaveCount(0);
    await expect(page.locator('#root')).not.toBeEmpty();
    expect(pageErrors).toEqual([]);
  });
}

test('a client-side route change loads its chunk with no page errors', async ({ app, page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await page.goto(`${app.baseUrl}/cards`, { waitUntil: 'load' });
  await expect(page.locator('#root .boot-shell')).toHaveCount(0);
  const requestsBefore = await page.evaluate(() => performance.getEntriesByType('resource').length);

  await page.locator('a[href="/picks"]:visible').first().click();

  await expect(page).toHaveURL(/\/picks$/);
  await expect(page.locator('#root .boot-shell')).toHaveCount(0);
  await expect(page.locator('main, [role="main"]').first()).toBeVisible();
  expect(await page.evaluate(() => performance.getEntriesByType('resource').length)).toBeGreaterThanOrEqual(requestsBefore);
  expect(pageErrors).toEqual([]);
});

// These contexts block the service worker, as on a first visit before it is ready.
test('a link without a signal keeps Festie on the screen, and Try again opens the page once the signal is back', async ({ app, page }) => {
  await page.goto(`${app.baseUrl}/login`);
  await page.waitForLoadState('networkidle');
  await page.context().setOffline(true);
  await page.getByRole('link', { name: 'Forgot password?' }).click();
  await expect(page.getByRole('heading', { name: "You're offline" })).toBeVisible();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: "You're offline" })).toBeVisible();
  await page.context().setOffline(false);
  await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(true);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible();
});

test('a page that failed offline opens on a later visit once the signal is back', async ({ app, page }) => {
  await page.goto(`${app.baseUrl}/login`);
  await page.waitForLoadState('networkidle');
  await page.context().setOffline(true);
  await page.getByRole('link', { name: 'Forgot password?' }).click();
  await expect(page.getByRole('heading', { name: "You're offline" })).toBeVisible();
  await page.goBack();
  await page.context().setOffline(false);
  await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(true);
  await page.getByRole('link', { name: 'Forgot password?' }).click();
  await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible();
});

test('a main tab opens with the signal back after its background load failed offline', async ({ app, page }) => {
  await registerViaApi(page.context(), app, 'signal_drop');
  let dropped = false;
  // The signal goes as soon as Festie loads the Picks page in the background.
  await page.route(/\/assets\/picks-[^/]*\.js$/, async (route) => {
    if (!dropped) await page.context().setOffline(true);
    dropped = true;
    await route.abort();
  });
  const failed = page.waitForEvent('requestfailed', (r) => /\/assets\/picks-[^/]*\.js$/.test(r.url()));
  await page.goto(`${app.baseUrl}/cards`);
  await failed;
  await page.waitForTimeout(500);
  await page.unroute(/\/assets\/picks-[^/]*\.js$/);
  await page.context().setOffline(false);
  await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(true);
  await page.locator('a[href="/picks"]:visible').first().click();
  await expect(page).toHaveURL(/\/picks$/);
  await expect(page.getByRole('heading', { name: 'My picks' })).toBeVisible();
});
