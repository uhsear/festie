import { test, expect, API_HEADERS, createCrewViaApi, loginAdminUi, openUserContext, registerViaApi, signIn } from './fixtures.js';

/**
 * Critical-flow browser E2E: sign in, join by invite, meeting point, SOS,
 * offline expense, leaving with money open, admin lineup import. One test per flow, Chromium only.
 *
 * Each test seeds its own users through the API with a Date.now() suffix, so
 * flows never share state. Selectors use roles and accessible names; no
 * data-testid was added to app code for this suite.
 *
 * The service worker is blocked (playwright.config.cjs `serviceWorkers: 'block'`),
 * so the offline test exercises the in-page write queue, not the service worker.
 */

test.describe('critical flows', () => {
  // A single test signs up more people from one address than the default 10 per 5 minutes allows.
  test('the e2e server does not throttle repeated sign-ups from one address', async ({ app, page }) => {
    for (let i = 0; i < 15; i++) {
      await registerViaApi(page.context(), app, `burst_${i}_${Date.now()}`);
    }
  });

  // Limit counters live in Redis, outside the per-test server. While every server shared them, a fast run left a
  // random later page without its festivals (nightly issues 190 and 1467). Two tests, 160 requests, limit 120.
  for (const run of ['first', 'second']) {
    test(`each e2e server starts with fresh rate limits, ${run} server`, async ({ app, page }) => {
      for (let i = 0; i < 80; i++) {
        const res = await page.request.get(`${app.baseUrl}/api/v1/festivals`);
        expect(res.status(), `request ${i + 1}`).toBe(200);
      }
    });
  }

  test('sign in with an existing account shows the profile badge', async ({ app, page }) => {
    const username = `signin_${Date.now()}`;
    await registerViaApi(page.context(), app, username);

    await signIn(page, app, username);

    await expect(page).toHaveURL(/\/cards$/);
    await page.locator('[data-testid="profile-badge"]').click();
    await expect(page.locator('[data-testid="user-menu-profile"]')).toBeVisible();
  });

  test('a second user joins a crew by invite link and the owner sees them', async ({ app, page, browser }) => {
    const owner = `owner_${Date.now()}`;
    await registerViaApi(page.context(), app, owner);
    const crew = await createCrewViaApi(page.context(), app, `Invite Crew ${Date.now()}`);
    await signIn(page, app, owner);

    const joinerContext = await openUserContext(browser);
    try {
      const joiner = `joiner_${Date.now()}`;
      await registerViaApi(joinerContext, app, joiner);
      const joinerPage = await joinerContext.newPage();
      await signIn(joinerPage, app, joiner);

      await joinerPage.goto(`${app.baseUrl}/?joinCrew=${crew.inviteCode}`);
      await joinerPage.getByRole('button', { name: 'Join crew', exact: true }).click();
      await expect(joinerPage).toHaveURL(/\/crew\?tab=members/);
      // The address alone is not enough: the lineup once stayed on screen under the crew's address.
      await expect(joinerPage.getByRole('tabpanel')).toContainText(joiner);

      await page.goto(`${app.baseUrl}/crew?tab=members`);
      await expect(page.getByRole('tabpanel')).toContainText(joiner);
    } finally {
      await joinerContext.close();
    }
  });

  test('a meeting point with a label and a time shows in the list and survives a reload', async ({ app, page }) => {
    const username = `meeter_${Date.now()}`;
    await registerViaApi(page.context(), app, username);
    const crew = await createCrewViaApi(page.context(), app, `Meet Crew ${Date.now()}`);
    await signIn(page, app, username);

    const label = `Main gate ${Date.now()}`;
    const meetAt = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 16);

    await page.goto(`${app.baseUrl}/crew?tab=find`);
    await page.getByRole('button', { name: 'Add meeting point', exact: true }).click();
    await page.getByLabel('Name', { exact: true }).fill(label);
    await page.getByLabel('Place', { exact: true }).fill('By the ticket booth');
    await page.getByLabel(/^Meet at/).fill(meetAt);
    await page.getByRole('button', { name: 'Add', exact: true }).click();

    // Exact: the crew activity feed also echoes the label as ": <label>".
    await expect(page.getByText(label, { exact: true })).toBeVisible();
    await expect(page.getByText('By the ticket booth')).toBeVisible();

    await page.reload();
    await expect(page.getByText(label, { exact: true })).toBeVisible();

    const res = await page.context().request.get(`${app.baseUrl}/api/v1/crews/${crew.id}/meeting-points`);
    expect(res.ok()).toBe(true);
    const body = (await res.json()) as { data: unknown };
    const points = (Array.isArray(body.data) ? body.data : (body.data as { meetingPoints: unknown[] }).meetingPoints) as {
      label: string;
      meet_at?: string | null;
      meetAt?: string | null;
    }[];
    const saved = points.find((p) => p.label === label);
    const savedAt = saved?.meet_at ?? saved?.meetAt;
    expect(savedAt).toBeTruthy();
    expect(new Date(savedAt as string).getTime()).toBe(new Date(meetAt).getTime());
  });

  test('raising an SOS shows the alert and clearing it removes it', async ({ app, page }) => {
    const username = `sosraiser_${Date.now()}`;
    await registerViaApi(page.context(), app, username);
    await createCrewViaApi(page.context(), app, `SOS Crew ${Date.now()}`);
    await signIn(page, app, username);

    await page.goto(`${app.baseUrl}/crew?tab=find`);
    const panel = page.getByRole('tabpanel');
    // The one persistent control: Enter opens the confirm dialog, no press-and-hold needed.
    await page.getByRole('button', { name: 'Send SOS', exact: true }).press('Enter');
    await page.getByRole('dialog').getByRole('button', { name: /^Send SOS to / }).click();

    await expect(panel.getByText('You sent an SOS')).toBeVisible();

    await panel.getByRole('button', { name: "I'm safe — clear SOS" }).click();
    await page.getByRole('dialog').getByRole('button', { name: "I'm safe", exact: true }).click();

    await expect(panel.getByText('You sent an SOS')).toHaveCount(0);
  });

  test('an SOS raised by one member shows for another member and clears for them', async ({ app, page, browser }) => {
    const raiser = `sosfrom_${Date.now()}`;
    await registerViaApi(page.context(), app, raiser);
    const crew = await createCrewViaApi(page.context(), app, `SOS Pair ${Date.now()}`);
    await signIn(page, app, raiser);

    const watcherContext = await openUserContext(browser);
    try {
      const watcher = `soswatch_${Date.now()}`;
      await registerViaApi(watcherContext, app, watcher);
      const watcherPage = await watcherContext.newPage();
      await signIn(watcherPage, app, watcher);
      await watcherPage.goto(`${app.baseUrl}/?joinCrew=${crew.inviteCode}`);
      await watcherPage.getByRole('button', { name: 'Join crew', exact: true }).click();
      await expect(watcherPage).toHaveURL(/\/crew\?tab=members/);
      await watcherPage.goto(`${app.baseUrl}/crew?tab=find`);

      await page.goto(`${app.baseUrl}/crew?tab=find`);
      await page.getByRole('button', { name: 'Send SOS', exact: true }).press('Enter');
      await page.getByRole('dialog').getByRole('button', { name: /^Send SOS to / }).click();
      await expect(page.getByRole('tabpanel').getByText('You sent an SOS')).toBeVisible();

      const alert = watcherPage.getByTestId('sos-banner').filter({ hasText: `${raiser} sent an SOS` });
      await expect(alert).toBeVisible({ timeout: 30_000 });
      // The banner owns a 48px slot from its first render (#1037), so shrinking
      // to the pill moves nothing. Its arrival does reflow the page: it takes
      // the banner slot, and a higher-priority banner such as "Confirm your email" yields.
      const mainFull = await watcherPage.locator('#main-content').boundingBox();
      // The pill drops the "Find" label (display: none), which is how the test sees compaction.
      await expect(alert.getByText('Find', { exact: true })).toBeHidden({ timeout: 15_000 });
      expect(await watcherPage.locator('#main-content').boundingBox()).toEqual(mainFull);

      // The banner may cover the page only while it flashes: once it shrinks to a pill,
      // the festival picker under it must take a click for as long as the SOS lasts.
      await watcherPage.getByRole('link', { name: 'Lineup' }).first().click();
      await expect(watcherPage.getByTestId('festival-select')).toBeVisible();
      const banner = watcherPage.getByTestId('sos-banner');
      await expect(banner.getByRole('button')).toBeVisible();
      await watcherPage.getByTestId('festival-select').click({ trial: true });

      await page.getByRole('tabpanel').getByRole('button', { name: "I'm safe — clear SOS" }).click();
      await page.getByRole('dialog').getByRole('button', { name: "I'm safe", exact: true }).click();
      await expect(banner).toHaveCount(0, { timeout: 30_000 });
    } finally {
      await watcherContext.close();
    }
  });

  test('an expense added offline shows as pending, syncs once and is not duplicated', async ({ app, page }) => {
    const username = `spender_${Date.now()}`;
    await registerViaApi(page.context(), app, username);
    const crew = await createCrewViaApi(page.context(), app, `Money Crew ${Date.now()}`);
    await signIn(page, app, username);

    const description = `Gas ${Date.now()}`;
    await page.goto(`${app.baseUrl}/crew?tab=money`);
    await page.getByRole('button', { name: 'Add expense', exact: true }).click();
    await page.getByLabel('Description').fill(description);
    await page.getByLabel('Amount').fill('42.50');

    await page.context().setOffline(true);
    await page.getByRole('button', { name: 'Add expense', exact: true }).click();

    await expect(page.getByText(description)).toBeVisible();
    await expect(page.getByText('Not sent yet')).toBeVisible();

    await page.context().setOffline(false);
    // The replay is done when the pending marker is gone.
    await expect(page.getByText('Not sent yet')).toHaveCount(0, { timeout: 30_000 });

    const res = await page.context().request.get(`${app.baseUrl}/api/v1/crews/${crew.id}/expenses`);
    expect(res.ok()).toBe(true);
    const { data } = (await res.json()) as { data: { description: string; amount: string }[] };
    const saved = data.filter((e) => e.description === description);
    expect(saved).toHaveLength(1);
    expect(Number(saved[0]?.amount)).toBe(42.5);
  });

  test('expenses added across two offline cycles each sync once', async ({ app, page }) => {
    const username = `cycler_${Date.now()}`;
    await registerViaApi(page.context(), app, username);
    const crew = await createCrewViaApi(page.context(), app, `Cycle Crew ${Date.now()}`);
    await signIn(page, app, username);
    await page.goto(`${app.baseUrl}/crew?tab=money`);

    const descriptions = [`Ice ${Date.now()}`, `Water ${Date.now()}`];
    for (const description of descriptions) {
      await page.getByRole('button', { name: 'Add expense', exact: true }).click();
      await page.getByLabel('Description').fill(description);
      await page.getByLabel('Amount').fill('10');

      await page.context().setOffline(true);
      await page.getByRole('button', { name: 'Add expense', exact: true }).click();
      await expect(page.getByText(description)).toBeVisible();
      await expect(page.getByText('Not sent yet')).toBeVisible();

      await page.context().setOffline(false);
      await expect(page.getByText('Not sent yet')).toHaveCount(0, { timeout: 30_000 });
    }

    // A reconnect refetch can drop the "Not sent yet" row before the replay lands, so poll the server.
    for (const description of descriptions) {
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
    }
  });

  test('leaving forgives only the open dollar, and the people in a removed ride are told', async ({ app, page, browser }) => {
    const stamp = Date.now();
    const [ana, ben, cleo] = ['ana', 'ben', 'cleo'].map((name) => `${name}_${stamp}`) as [string, string, string];
    const [benContext, cleoContext] = [await openUserContext(browser), await openUserContext(browser)];
    try {
      const contexts = [page.context(), benContext, cleoContext];
      for (const [i, name] of [ana, ben, cleo].entries()) await registerViaApi(contexts[i]!, app, name);
      const crew = await createCrewViaApi(page.context(), app, `Trip Crew ${stamp}`);
      const call = async (context: typeof benContext, method: string, path: string, data?: object) => {
        const headers = { 'content-type': 'application/json', 'x-festie-request': '1' };
        const res = await context.request.fetch(`${app.baseUrl}/api/v1/crews${path}`, { method, headers, data });
        expect(res.ok(), `${method} ${path}: ${res.status()}`).toBe(true);
        return (await res.json()).data;
      };
      for (const context of [benContext, cleoContext]) {
        await call(context, 'POST', '/join', { inviteCode: crew.inviteCode });
      }
      const { members } = (await call(page.context(), 'GET', `/${crew.id}`)) as { members: { userId: string; username: string }[] };
      const idOf = (name: string) => members.find((m) => m.username === name)!.userId;
      const splitWith = [ana, ben, cleo].map(idOf);
      const money = `/${crew.id}/expenses`;
      await call(page.context(), 'POST', money, { description: 'Campsite', amount: 90, splitWith });
      await call(benContext, 'POST', `${money}/settle`, { toUserId: idOf(ana), amount: 30 });
      await call(page.context(), 'POST', money, { description: 'Ice', amount: 3, splitWith });
      const { offer } = await call(page.context(), 'POST', `/${crew.id}/rides`, { driver: 'Ana van', seats: 3 });
      await call(cleoContext, 'POST', `/${crew.id}/rides/${offer.id}/seat`);

      const cleoPage = await cleoContext.newPage();
      await signIn(cleoPage, app, cleo);
      await cleoPage.goto(`${app.baseUrl}/crew?tab=money`);
      // The answer at the top of Money: the name is its heading, the amount its big figure.
      const owed = cleoPage.locator('section').filter({ has: cleoPage.getByRole('heading', { name: `You owe ${ana}`, exact: true }) });
      await expect(owed.getByText('$31.00', { exact: true })).toBeVisible();

      await call(benContext, 'DELETE', `/${crew.id}/leave`);
      await expect(owed.getByText('$31.50', { exact: true })).toBeVisible();
      await expect(
        cleoPage.getByText(`${ben} left and still owed $1.00. The people who shared those costs now share it.`),
      ).toBeVisible();

      await call(page.context(), 'DELETE', `/${crew.id}/rides/${offer.id}`);
      await cleoPage.goto(`${app.baseUrl}/crew?tab=find`);
      await expect(cleoPage.getByText('removed a ride')).toBeVisible();
      const inbox = async (context: typeof benContext) => {
        const res = await context.request.get(`${app.baseUrl}/api/v1/notifications/history`);
        expect(res.ok(), `notification history: ${res.status()}`).toBe(true);
        return JSON.stringify(await res.json());
      };
      await expect.poll(() => inbox(cleoContext)).toContain(`${ana} removed the ride you had a seat in.`);
      expect(await inbox(page.context())).not.toContain('removed the ride');
    } finally {
      await Promise.all([benContext.close(), cleoContext.close()]);
    }
  });

  test('a change that failed once on a good line is sent by itself', async ({ app, page }) => {
    const username = `patchy_${Date.now()}`;
    await registerViaApi(page.context(), app, username);
    const crew = await createCrewViaApi(page.context(), app, `Patchy Crew ${Date.now()}`);
    await signIn(page, app, username);
    await page.goto(`${app.baseUrl}/crew?tab=plan`);
    await page.getByRole('button', { name: 'Add packing item' }).click();
    await page.getByLabel('Item', { exact: true }).fill('Lamp');

    let sends = 0;
    await page.route(`**/api/v1/crews/${crew.id}/packing`, (route) =>
      route.request().method() === 'POST' && ++sends === 1 ? route.abort() : route.continue(),
    );
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.getByText(/^Offline, 1 change waiting/)).toBeVisible();

    // No tap, no tab change and no 'online' event from here on.
    const saved = async () => {
      const res = await page.context().request.get(`${app.baseUrl}/api/v1/crews/${crew.id}/packing`);
      const { data } = (await res.json()) as { data: { items: { label: string }[] } };
      return data.items.map((i) => i.label);
    };
    await expect.poll(saved, { timeout: 20_000 }).toEqual(['Lamp']);
    await expect(page.getByText(/^(Offline, |Syncing )/)).toHaveCount(0);
    await expect(page.getByText('Lamp', { exact: true })).toBeVisible();
    expect(sends).toBe(2);
  });

  test('someone who lost the last seat while offline sees who has it, and why', async ({ app, page, browser }) => {
    const [ben, cleo] = [`ben_${Date.now()}`, `cleo_${Date.now()}`];
    await registerViaApi(page.context(), app, cleo);
    const benContext = await openUserContext(browser);
    try {
      await registerViaApi(benContext, app, ben);
      const crew = await createCrewViaApi(benContext, app, `Ride Crew ${Date.now()}`);
      const api = `${app.baseUrl}/api/v1/crews`;
      const post = async (context: typeof benContext, path: string, data = {}) => {
        const res = await context.request.post(`${api}${path}`, { headers: API_HEADERS, data });
        expect(res.ok(), `${path} failed (${res.status()})`).toBe(true);
        return ((await res.json()) as { data: { offer: { id: string } } }).data;
      };
      await post(page.context(), '/join', { inviteCode: crew.inviteCode });
      const { offer } = await post(benContext, `/${crew.id}/rides`, { driver: 'Vera', seats: 1 });

      await signIn(page, app, cleo);
      await page.goto(`${app.baseUrl}/crew?tab=plan`);
      const seat = page.getByRole('button', { name: 'Take a seat: Vera' });
      await expect(seat).toBeVisible();
      // The socket must be back while the change still waits: that is when the lists were left as they were.
      await page.route(`**/rides/${offer.id}/seat`, async (route) => {
        await new Promise((r) => setTimeout(r, 3_000));
        await route.continue();
      });
      await page.context().setOffline(true);
      await seat.click();
      await expect(page.getByText('Riding: You')).toBeVisible();
      await post(benContext, `/${crew.id}/rides/${offer.id}/seat`);
      await page.context().setOffline(false);

      await page.getByRole('button', { name: "Review changes that couldn't sync" }).click({ timeout: 30_000 });
      const sheet = page.getByRole('dialog');
      await expect(sheet.getByText('Take a seat', { exact: true })).toBeVisible();
      await expect(sheet.getByText(/This ride is full\. Dismiss it, or Try again/)).toBeVisible();
      await expect(page.getByText(`Riding: ${ben}`)).toBeAttached();
      await expect(page.getByText('Riding: You')).toHaveCount(0);
    } finally {
      await benContext.close();
    }
  });

  test('a refused expense stays in Money with its marker until it is dismissed', async ({ app, page, browser }) => {
    const [ben, cleo] = [`splitben_${Date.now()}`, `splitcleo_${Date.now()}`];
    await registerViaApi(page.context(), app, cleo);
    const benContext = await openUserContext(browser);
    try {
      await registerViaApi(benContext, app, ben);
      const crew = await createCrewViaApi(page.context(), app, `Split Crew ${Date.now()}`);
      const crews = `${app.baseUrl}/api/v1/crews`;
      const join = await benContext.request.post(`${crews}/join`, { headers: API_HEADERS, data: { inviteCode: crew.inviteCode } });
      expect(join.ok(), `join failed (${join.status()})`).toBe(true);

      await signIn(page, app, cleo);
      await page.goto(`${app.baseUrl}/crew?tab=money`);
      await page.getByRole('button', { name: 'Add expense', exact: true }).click();
      const description = `Gas ${Date.now()}`;
      await page.getByLabel('Description').fill(description);
      await page.getByLabel('Amount').fill('42.50');
      await page.context().setOffline(true);
      await page.getByRole('button', { name: 'Add expense', exact: true }).click();
      await expect(page.getByText('Not sent yet')).toBeVisible();

      // The expense is split with Ben, so the server refuses it once he has left.
      const leave = await benContext.request.delete(`${crews}/${crew.id}/leave`, { headers: API_HEADERS });
      expect(leave.ok(), `leave failed (${leave.status()})`).toBe(true);
      await page.context().setOffline(false);

      const review = page.getByRole('button', { name: "Review changes that couldn't sync" });
      await expect(review).toBeVisible({ timeout: 30_000 });
      const row = page.getByText(description);
      const marker = page.getByText("Couldn't send. Review it in the banner above.");
      const staysListed = async () => {
        // Give the list reads that follow time to land.
        await page.waitForTimeout(4_000);
        await expect(row).toBeVisible();
        await expect(marker).toBeVisible();
      };
      await staysListed();
      await page.reload();
      await expect(review).toBeVisible();
      await staysListed();

      await review.click();
      await page.getByRole('button', { name: /^Dismiss (?!all)/ }).click();
      await page.getByRole('button', { name: 'Dismiss', exact: true }).last().click();
      await expect(row).toHaveCount(0);
    } finally {
      await benContext.close();
    }
  });

  test('an admin imports a pasted lineup and the sets appear in the schedule', async ({ app, page }) => {
    await loginAdminUi(page, app);

    await page.goto(`${app.baseUrl}/admin?tab=festivals&festival=fest-1&view=import`);
    await page
      .getByLabel(/Paste cells from Google Sheets/)
      .fill(
        [
          'artist,stage,day,date,start,end',
          'Zeta Wave,Main Stage,Friday,2026-06-05,15:00,16:00',
          'Omicron,Forest Stage,Friday,2026-06-05,16:30,17:30',
        ].join('\n'),
      );
    await page.getByRole('button', { name: 'Next: match columns' }).click();
    await page.getByRole('button', { name: 'Check rows' }).click();
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Import', exact: true }).click();
    await expect(page.getByText(/Import done\./)).toBeVisible();

    await page.goto(`${app.baseUrl}/cards`);
    await expect(page.locator('[data-testid="set-card"][data-artist="Zeta Wave"]')).toBeVisible();
    await expect(page.locator('[data-testid="set-card"][data-artist="Omicron"]')).toBeVisible();
  });

  test('an Excel CSV keeps its accents and US dates, and leaving the import asks first', async ({ app, page }) => {
    await loginAdminUi(page, app);
    await page.goto(`${app.baseUrl}/admin?tab=festivals&festival=fest-1&view=import`);

    // latin1 writes one byte for each letter, as the plain CSV of Excel does.
    const csv = 'artist,stage,date,start,end\nBjörk Test,Main Stage,6/5/2026,3:00:00 PM,4:00:00 PM\n';
    await page.getByLabel('Lineup file').setInputFiles({ name: 'lineup.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'latin1') });
    await expect(page.getByRole('dialog', { name: 'Are these names right?' })).toContainText('Björk Test');
    await page.getByRole('button', { name: 'Yes, use them' }).click();
    await page.getByRole('button', { name: 'Next: match columns' }).click();
    await page.getByRole('button', { name: 'Check rows' }).click();
    const row = page.getByRole('row').filter({ hasText: 'Björk Test' });
    await expect(row).toContainText('15:00');
    await expect(row).toContainText('Friday');
    await expect(page.getByRole('button', { name: 'Import', exact: true })).toBeEnabled();

    const question = page.getByRole('dialog', { name: 'Discard changes?' });
    await page.getByRole('tab', { name: 'Details' }).click();
    await question.getByRole('button', { name: 'Cancel' }).click();
    await expect(row).toBeVisible();
    await page.getByRole('tab', { name: 'Details' }).click();
    await question.getByRole('button', { name: 'Discard' }).click();
    await expect(page.getByLabel('Festival Name')).toBeVisible();
  });
});
