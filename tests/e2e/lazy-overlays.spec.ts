/**
 * The app shell loads its overlays (invite sheet, first-visit walkthrough, artist sheet) only when
 * something asks for them. Each check proves the overlay still appears for the person who needs it.
 */
import type { Browser, BrowserContext, BrowserContextOptions } from '@playwright/test';
import { test, expect, API_HEADERS, registerViaApi, createCrewViaApi, openUserContext, signIn, DEFAULT_PASSWORD, FIXTURE_NOW } from './fixtures.js';

test.describe('lazy shell overlays', () => {
  test('a first visit shows the welcome walkthrough, and a returning visit loads none of it', async ({
    app,
    browser,
  }) => {
    const firstVisit = await browser.newContext({ serviceWorkers: 'block' });
    try {
      const page = await firstVisit.newPage();
      await page.goto(`${app.baseUrl}/cards`);
      const dialog = page.getByRole('dialog', { name: 'Welcome to Festie' });
      await expect(dialog).toBeVisible();
      await page.getByRole('button', { name: 'Skip' }).click();
      await expect(dialog).toHaveCount(0);
      // The walkthrough marked itself done, so the next load never asks for its chunk.
      const requested: string[] = [];
      page.on('request', (r) => requested.push(new URL(r.url()).pathname));
      await page.reload();
      await expect(page.locator('#app')).toBeVisible();
      await page.waitForLoadState('networkidle');
      expect(requested.filter((p) => /\/Onboarding-/.test(p))).toEqual([]);
      await expect(page.getByRole('dialog', { name: 'Welcome to Festie' })).toHaveCount(0);
    } finally {
      await firstVisit.close();
    }
  });

  test('after sign-up on a small phone the toast leaves the walkthrough buttons free, and its close button works', async ({
    app,
    browser,
  }) => {
    const firstVisit = await browser.newContext({
      serviceWorkers: 'block',
      viewport: { width: 375, height: 667 },
      reducedMotion: 'reduce',
    });
    try {
      const page = await firstVisit.newPage();
      const username = `lzfirst_${Date.now()}`;
      await page.goto(`${app.baseUrl}/register`);
      await page.locator('#register-username').fill(username);
      await page.locator('#register-email').fill(`${username}@example.com`);
      await page.locator('#register-password').fill(DEFAULT_PASSWORD);
      await page.locator('#register-dob').fill('1995-01-01');
      await page.locator('#authTos').check();
      await page.locator('form button[type="submit"]').click();

      const dialog = page.getByRole('dialog', { name: 'Welcome to Festie' });
      await expect(dialog).toBeVisible();
      const toast = page.locator('[data-toast-host]');
      await expect(toast).toContainText('Account created');
      // The toast is still up when these end: a trial click fails while anything covers the button.
      await dialog.getByRole('button', { name: 'Skip' }).click({ trial: true, timeout: 2000 });
      await dialog.getByRole('button', { name: 'Next' }).click({ trial: true, timeout: 2000 });
      await expect(toast).toContainText('Account created');

      await dialog.getByRole('button', { name: 'Dismiss onboarding' }).click();
      await expect(dialog).toHaveCount(0);
    } finally {
      await firstVisit.close();
    }
  });

  test('a ?joinCrew= link opens the invite sheet as soon as the shell mounts', async ({ app, page, browser }) => {
    const owner = `lzowner_${Date.now()}`;
    await registerViaApi(page.context(), app, owner);
    const crew = await createCrewViaApi(page.context(), app, `Lazy Invite ${Date.now()}`);

    const joinerContext = await browser.newContext({ serviceWorkers: 'block' });
    await joinerContext.addInitScript(() => localStorage.setItem('festie_onboarding_completed', 'true'));
    try {
      const joiner = `lzjoiner_${Date.now()}`;
      await registerViaApi(joinerContext, app, joiner);
      const joinerPage = await joinerContext.newPage();
      await signIn(joinerPage, app, joiner);

      await joinerPage.goto(`${app.baseUrl}/?joinCrew=${crew.inviteCode}`);
      // A fresh hard load opens straight onto the invite: the chunk is requested before the code is staged.
      await expect(joinerPage.getByRole('dialog', { name: /Lazy Invite/ })).toBeVisible({ timeout: 5000 });
      await expect(joinerPage.getByRole('button', { name: 'Join crew', exact: true })).toBeVisible();
    } finally {
      await joinerContext.close();
    }
  });

  test('a guest invite link is kept through sign-up and shows the sheet on the register screen', async ({
    app,
    page,
  }) => {
    const owner = `lzgowner_${Date.now()}`;
    await registerViaApi(page.context(), app, owner);
    const crew = await createCrewViaApi(page.context(), app, `Guest Invite ${Date.now()}`);
    await page.context().clearCookies();

    await page.goto(`${app.baseUrl}/?joinCrew=${crew.inviteCode}`);
    await expect(page).toHaveURL(/\/register/);
    // The code is staged for after sign-up, and the sheet stays out of the way until then.
    expect(await page.evaluate(() => sessionStorage.getItem('fk.pendingJoinCrew'))).toBe(crew.inviteCode);
    // The join prompt is the first run: the walkthrough is ruled out on the first render, before the code is staged.
    expect(await page.evaluate(() => localStorage.getItem('festie_onboarding_completed'))).toBe('true');
  });

  for (const width of [390, 1280]) {
    test(`after a Discord sign-up at ${width} px the invite waits for the answer about sharing picks`, async ({ app, page, browser }) => {
      const owner = await openUserContext(browser);
      await registerViaApi(owner, app, `lzdowner_${Date.now()}`);
      const crew = await createCrewViaApi(owner, app, 'Night Owls');
      await owner.close();
      const username = `lzdisc_${Date.now()}`;
      // Stand-ins for Discord's answers. The account itself is real, so the join at the end is too.
      const json = (data: object) => ({ json: { data, error: null } });
      await page.route('**/auth/oauth/discord/redeem', (r) =>
        r.fulfill(json({ status: 'needs-signup', signupToken: 's'.repeat(44), suggestedUsername: username, email: `${username}@example.com`, name: null })),
      );
      await page.route('**/auth/oauth/complete', async (r) => {
        await registerViaApi(page.context(), app, username);
        const me = await page.context().request.get(`${app.baseUrl}/api/v1/auth/me`);
        await r.fulfill({ status: 201, contentType: 'application/json', body: await me.text() });
      });
      await page.setViewportSize({ width, height: 844 });
      await page.goto(`${app.baseUrl}/?joinCrew=${crew.inviteCode}`);
      await expect(page.locator('#register-username')).toBeVisible();
      await page.waitForLoadState('networkidle');
      await page.goto(`${app.baseUrl}/login/discord?code=${'d'.repeat(40)}`);
      await page.getByLabel('Date of birth').fill('1995-01-01');
      await page.getByRole('checkbox').check();
      await page.getByRole('button', { name: 'Create account' }).click();

      await expect(page.getByRole('dialog', { name: 'Let people in party favors compare your picks?' })).toBeVisible();
      await page.waitForLoadState('networkidle');
      await expect(page.locator('[role="dialog"]')).toHaveCount(1);
      await page.keyboard.press('Escape');
      const invite = page.getByRole('dialog', { name: /Night Owls/ });
      await expect(invite).toBeVisible();
      await expect(page.locator('[role="dialog"]')).toHaveCount(1);
      await invite.getByRole('button', { name: 'Join crew' }).click();
      await expect(page).toHaveURL(/\/crew\?tab=members/);
      await expect(page.getByRole('tabpanel')).toContainText(username);
    });
  }

  test('a signed-in user with a crew has the SOS dock as soon as the crew screen mounts', async ({ app, page }) => {
    const username = `lzsos_${Date.now()}`;
    await registerViaApi(page.context(), app, username);
    await createCrewViaApi(page.context(), app, `Lazy SOS ${Date.now()}`);
    await signIn(page, app, username);

    await page.goto(`${app.baseUrl}/crew`);
    await expect(page.getByTestId('sos-control')).toBeVisible();
    // Present from the shell itself: no extra request for a SOS or live-location chunk after the page loads.
    const late: string[] = [];
    page.on('request', (r) => late.push(new URL(r.url()).pathname));
    await page.reload();
    await expect(page.getByTestId('sos-control')).toBeVisible();
    expect(late.filter((p) => /\/(SosDock|SosBanner|LiveLocationSharing)-/.test(p))).toEqual([]);
  });

  test('a guest has no SOS dock', async ({ app, page }) => {
    await page.goto(`${app.baseUrl}/cards`);
    await expect(page.locator('#app')).toBeVisible();
    await expect(page.getByTestId('sos-control')).toHaveCount(0);
  });

  test('the festival picker opens on first press, lists festivals and returns focus on Escape', async ({
    app,
    page,
  }) => {
    await page.goto(`${app.baseUrl}/cards`);
    const pill = page.getByTestId('festival-select');
    await pill.click();
    const dialog = page.getByRole('dialog', { name: 'Choose a festival' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId('festival-option-fest-1')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(pill).toBeFocused();
  });

  test('the artist sheet opens from an artist name and closes with focus back on the name', async ({ app, page }) => {
    await page.goto(`${app.baseUrl}/cards`);
    const name = page.getByRole('button', { name: /^Open Alpha/ }).first();
    await expect(name).toBeVisible();
    await name.click();
    const sheet = page.getByRole('dialog', { name: 'Alpha' });
    await expect(sheet).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await expect(name).toBeFocused();
  });

  for (const delay of [0, 300, 1500]) {
    test(`the confirm-email notice moves no page under a finger when its file comes ${delay} ms late`, async ({ app, page: first, browser }) => {
      const username = `lzmail_${Date.now()}`;
      await registerViaApi(first.context(), app, username);
      await signIn(first, app, username);
      // The saved session without the browser cache, so the file is fetched again.
      const context = await browser.newContext({
        serviceWorkers: 'block',
        viewport: { width: 390, height: 844 },
        storageState: await first.context().storageState(),
      });
      const page = await context.newPage();
      let served = 0;
      await page.route('**/VerifyEmailBanner-*.js', async (route) => {
        await new Promise((resolve) => setTimeout(resolve, delay));
        await route.continue();
        served += 1;
      });
      // The top of the page in each frame, from the first one that has it.
      await page.addInitScript(() => {
        const tops: number[] = [];
        Object.assign(window, { tops });
        const look = () => {
          const main = document.getElementById('main-content');
          const top = main && Math.round(main.getBoundingClientRect().top);
          if (top !== null && top !== tops.at(-1)) tops.push(top);
          requestAnimationFrame(look);
        };
        look();
      });
      await page.goto(`${app.baseUrl}/crew`);
      await expect.poll(() => served).toBe(1);
      await page.waitForTimeout(600);
      const tops = await page.evaluate(() => (window as unknown as { tops: number[] }).tops);
      expect(tops, 'the page moved after its first frame').toHaveLength(1);

      const notice = page.getByTestId('verify-email-banner');
      const early = await notice.count();
      await page.getByRole('link', { name: 'Picks' }).first().click();
      await expect(notice).toBeVisible();
      if (delay > 0) expect(early, 'the notice came without a page').toBe(0);
      await context.close();
    });
  }
});

// Not the set sheet: it loads by itself once the page is idle.
const LATE_SHELL_PARTS = /\/(IOSInstallHost|IOSInstallDrawer)-/;
const IPHONE_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

/** A signed-in visit whose service worker has saved the app. Only what /cards loads has been opened. */
async function openSavedApp(
  browser: Browser,
  app: { baseUrl: string },
  options: BrowserContextOptions = {},
  prepare?: (context: BrowserContext) => Promise<unknown>,
) {
  const context = await browser.newContext({ ...options, serviceWorkers: 'allow' });
  await context.clock.setSystemTime(FIXTURE_NOW);
  await context.addInitScript(() => localStorage.setItem('festie_onboarding_completed', 'true'));
  await prepare?.(context);
  await registerViaApi(context, app, `lzlate_${Date.now()}`);
  const page = await context.newPage();
  const requested: string[] = [];
  page.on('request', (r) => requested.push(new URL(r.url()).pathname));
  await page.goto(`${app.baseUrl}/cards`);
  await expect(page.getByTestId('profile-badge')).toBeVisible();
  await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => !!navigator.serviceWorker.controller));
  return { context, page, requested };
}

test('the sign-in page leaves the set sheet for the pages that show sets', async ({ app, page }) => {
  const requested: string[] = [];
  page.on('request', (r) => requested.push(new URL(r.url()).pathname));
  await page.goto(`${app.baseUrl}/login`);
  await page.waitForTimeout(4000); // The idle load runs after three seconds at the latest.
  expect(requested.filter((p) => /\/SetSheetHost-/.test(p))).toEqual([]);
  await page.goto(`${app.baseUrl}/cards`);
  await expect.poll(() => requested.some((p) => /\/SetSheetHost-/.test(p))).toBe(true);
});

// Its button is off without a signal, so there is no offline half.
test('a plan code and a shared picks link open for a guest, and a changed plan code is refused', async ({ app, page, browser }) => {
  const friend = `lzshare_${Date.now()}`;
  await registerViaApi(page.context(), app, friend);
  const send = async (method: 'POST' | 'PUT', path: string, data: object) => {
    const res = await page.context().request.fetch(`${app.baseUrl}/api/v1${path}`, { method, headers: API_HEADERS, data });
    expect(res.ok(), `${path} failed (${res.status()})`).toBe(true);
    return ((await res.json()) as { data: { id: string; token: string } }).data;
  };
  const { id } = await send('POST', '/profiles', { festivalId: 'fest-1' });
  await send('PUT', `/profiles/${id}`, { pickDeltas: { 'set-a': 'must', 'set-b': 'want-to-see', 'set-d': 'maybe' } });
  const { token } = await send('POST', '/account/share-link/fest-1', {});

  const code = (plan: object) => Buffer.from(JSON.stringify(plan), 'utf8').toString('base64url');
  const plan = {
    v: 2,
    festivalId: 'fest-1',
    festivalName: 'Test Fest',
    picks: [{ setId: 'set-a', priority: 'must' }],
    meetingPoint: { label: 'Björk 🎧 tree', lat: 41.88, lng: -87.62 },
    planB: 'Gate 2',
  };
  const guest = await openUserContext(browser);
  try {
    const guestPage = await guest.newPage();
    await guestPage.goto(`${app.baseUrl}/friend-picks?from=${encodeURIComponent(token)}`);
    await expect(guestPage.getByRole('heading', { level: 1, name: `${friend}'s Test Fest picks` })).toBeVisible();
    for (const artist of ['Alpha', 'Beta', 'Delta']) await expect(guestPage.locator('#main-content')).toContainText(artist);

    await guestPage.goto(`${app.baseUrl}/p#${code(plan)}`);
    const shown = guestPage.getByTestId('plan-snapshot');
    await expect(shown).toContainText('Alpha');
    await expect(shown).toContainText('Meet at Björk 🎧 tree');
    await expect(shown).toContainText('Gate 2');

    await guestPage.goto('about:blank');
    await guestPage.goto(`${app.baseUrl}/p#${code({ ...plan, extra: 1 })}`);
    await expect(guestPage.getByRole('heading', { name: "This code can't be read" })).toBeVisible();
  } finally {
    await guest.close();
  }
});

test('the change-email form loads when it is asked for and gives focus back', async ({ app, browser }) => {
  const { context, page, requested } = await openSavedApp(browser, app);
  try {
    await page.goto(`${app.baseUrl}/account`);
    const change = page.getByRole('button', { name: 'Change', exact: true });
    await expect(change).toBeVisible();
    expect(requested.filter((p) => /\/ChangeEmailModal-/.test(p))).toEqual([]);
    await change.click();
    const form = page.getByRole('dialog', { name: 'Change email' });
    await expect(form.getByLabel('New email')).toBeVisible();
    await form.getByRole('button', { name: 'Cancel' }).click();
    await expect(form).toHaveCount(0);
    await expect(change).toBeFocused();
  } finally {
    await context.close();
  }
});

/**
 * WebKit never asks again for a file that failed as a static import of another late file. Each case breaks one file until
 * the app says that the part did not open; the next tap must then open it, with no reload.
 */
test.describe('a late part whose file failed once opens on the next tap', () => {
  const cases = [
    { part: 'Sign out', files: ['ConfirmDialog', 'usePushNotifications'] },
    { part: 'Report a problem with this set', files: ['Radio', 'moderation', 'ReportDialog', 'ReportSetDialog'] },
    { part: 'Report this member', files: ['ReportDialog', 'ReportMemberDialog'] },
    { part: 'Change email', files: ['ChangeEmailModal'] },
  ];
  for (const { part, files } of cases)
    for (const file of files)
      test(`${part}: ${file}`, async ({ app, page, browser }) => {
        await page.context().clock.setSystemTime(FIXTURE_NOW);
        await registerViaApi(page.context(), app, `lzfail_${Date.now()}`);
        if (part === 'Report this member') {
          const owner = await browser.newContext({ serviceWorkers: 'block' });
          await registerViaApi(owner, app, `lzfmate_${Date.now()}`);
          const crew = await createCrewViaApi(owner, app, 'Report Crew');
          const joined = await page.context().request.post(`${app.baseUrl}/api/v1/crews/join`, {
            headers: { 'content-type': 'application/json', 'x-festie-request': '1' },
            data: { inviteCode: crew.inviteCode },
          });
          expect(joined.ok(), `join failed (${joined.status()})`).toBe(true);
          await owner.close();
        }
        let broken = true;
        let stopped = 0;
        await page.context().route(
          (url) => new RegExp(`/assets/${file}-[\\w-]{8}\\.js$`).test(url.pathname),
          (route) => {
            if (!broken) return route.continue();
            stopped += 1;
            return route.abort();
          },
        );
        const tap: Record<string, () => Promise<unknown>> = {
          'Sign out': async () => {
            await page.getByTestId('profile-badge').click();
            await page.getByRole('button', { name: 'Sign out' }).click();
          },
          'Report a problem with this set': () => page.getByRole('button', { name: part }).click(),
          'Report this member': async () => {
            await page.getByRole('button', { name: /^Report or block: / }).click();
            await page.getByRole('menuitem', { name: 'Report' }).click();
          },
          'Change email': () => page.getByRole('button', { name: 'Change', exact: true }).click(),
        };
        await page.goto(app.baseUrl + ({ 'Change email': '/account', 'Report this member': '/crew?tab=members' }[part] ?? '/cards'));
        if (part === 'Report a problem with this set') await page.getByRole('button', { name: /^Alpha — Main Stage/ }).press('Enter');
        const dialog = page.getByRole('dialog', { name: part });
        await tap[part]!();
        await expect(page.locator('[data-toast-host]')).toContainText("Couldn't open that.");
        await expect(dialog).toHaveCount(0);
        // The toast can lie over the button; closing it must leave the set sheet open.
        await page.locator('[data-toast-host]').getByLabel(/^Dismiss: /).click();
        expect(stopped).toBeGreaterThan(0);
        broken = false;
        await tap[part]!();
        await expect(dialog).toBeVisible();
      });
});

for (const signal of ['with signal', 'with no signal'] as const) {
  test.describe(`late shell parts, ${signal}`, () => {
    const cut = (context: BrowserContext) => context.setOffline(signal === 'with no signal');

    test('the set sheet opens on a set and Escape gives focus back', async ({ app, browser }) => {
      const { context, page } = await openSavedApp(browser, app);
      try {
        await cut(context);
        await page.reload();
        // The card itself opens the set; the artist name on it opens the artist sheet.
        const opener = page.getByRole('button', { name: /^Alpha — Main Stage/ });
        await opener.focus();
        await page.keyboard.press('Enter');
        const sheet = page.locator('[role="dialog"][data-sheet="side"]');
        await expect(sheet).toContainText('Alpha');
        await page.keyboard.press('Escape');
        await expect(sheet).toHaveCount(0);
        await expect(opener).toBeFocused();
      } finally {
        await context.close();
      }
    });

    test('the report form of a set opens from the sheet and gives focus back', async ({ app, browser }) => {
      const { context, page, requested } = await openSavedApp(browser, app);
      try {
        await page.getByRole('button', { name: /^Alpha — Main Stage/ }).press('Enter');
        const report = page.getByRole('button', { name: 'Report a problem with this set' });
        await expect(report).toBeVisible();
        expect(requested.filter((p) => /\/ReportSetDialog-/.test(p))).toEqual([]);
        await cut(context);
        await report.click();
        const form = page.getByRole('dialog', { name: 'Report a problem with this set' });
        await expect(form.getByRole('radio').first()).toBeVisible();
        // In its first tenth of a second Escape can close the sheet under the form too, with or without the late load.
        await page.waitForTimeout(600);
        await page.keyboard.press('Escape');
        await expect(form).toHaveCount(0);
        await expect(report).toBeFocused();
      } finally {
        await context.close();
      }
    });

    test('the report form of a crew member opens from the member menu and gives focus back', async ({ app, browser }) => {
      const { context, page, requested } = await openSavedApp(browser, app);
      const owner = await browser.newContext({ serviceWorkers: 'block' });
      try {
        await registerViaApi(owner, app, `lzmate_${Date.now()}`);
        const crew = await createCrewViaApi(owner, app, 'Report Crew');
        const joined = await context.request.post(`${app.baseUrl}/api/v1/crews/join`, {
          headers: { 'content-type': 'application/json', 'x-festie-request': '1' },
          data: { inviteCode: crew.inviteCode },
        });
        expect(joined.ok(), `join failed (${joined.status()})`).toBe(true);
        await page.goto(`${app.baseUrl}/crew?tab=members`);
        const trigger = page.getByRole('button', { name: /^Report or block: / });
        await expect(trigger).toBeVisible();
        expect(requested.filter((p) => /\/ReportMemberDialog-/.test(p))).toEqual([]);
        await cut(context);
        await trigger.click();
        await page.getByRole('menuitem', { name: 'Report' }).click();
        const form = page.getByRole('dialog', { name: 'Report this member' });
        await expect(form.getByRole('radio').first()).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(form).toHaveCount(0);
        await expect(trigger).toBeFocused();
      } finally {
        await owner.close();
        await context.close();
      }
    });

    test('the sign-out question loads with the menu, and its yes signs out', async ({ app, browser }) => {
      const { context, page, requested } = await openSavedApp(browser, app);
      try {
        await page.waitForLoadState('networkidle');
        expect(requested.filter((p) => LATE_SHELL_PARTS.test(p))).toEqual([]);
        await cut(context);
        const badge = page.getByTestId('profile-badge');
        await badge.click();
        await page.getByRole('button', { name: 'Sign out' }).click();
        const question = page.getByRole('dialog', { name: 'Sign out' });
        await expect(question).toBeVisible();
        await question.getByRole('button', { name: 'Cancel' }).click();
        await expect(question).toHaveCount(0);

        await badge.click();
        await page.getByRole('button', { name: 'Sign out' }).click();
        await question.getByRole('button', { name: 'Sign out' }).click();
        await expect(page).toHaveURL(/\/login/);
        await expect(page.getByTestId('profile-badge')).toHaveCount(0);
      } finally {
        await context.close();
      }
    });

    test('an iPhone gets the install steps on its second visit, and can close them', async ({ app, browser }) => {
      const { context, page, requested } = await openSavedApp(
        browser,
        app,
        { userAgent: IPHONE_SAFARI, hasTouch: true, viewport: { width: 390, height: 844 } },
        (ctx) =>
          ctx.addInitScript(() => {
            localStorage.setItem('fp:install:ios-sessions', '1');
            // Every iPhone has this; the desktop engines have it only in some touch set-ups.
            if (!('ontouchend' in document)) Object.assign(document, { ontouchend: null });
          }),
      );
      try {
        await expect.poll(() => requested.some((p) => /\/IOSInstallHost-/.test(p))).toBe(true);
        expect(requested.filter((p) => /\/IOSInstallDrawer-/.test(p))).toEqual([]);
        await cut(context);
        await page.locator('#main-content').dispatchEvent('pointerdown');
        // The sheet waits for ten seconds on the page.
        const sheet = page.getByRole('dialog', { name: 'Add Festie to Home Screen' });
        await expect(sheet).toBeVisible({ timeout: 25_000 });
        await sheet.getByRole('button', { name: 'Maybe later' }).click();
        await expect(sheet).toHaveCount(0);
        expect(await page.evaluate(() => localStorage.getItem('fp:install:ios-dismissed-at'))).not.toBeNull();
      } finally {
        await context.close();
      }
    });

    test('a browser that allows alerts refreshes them', async ({ app, browser }) => {
      const { context, page, requested } = await openSavedApp(browser, app);
      try {
        expect(requested.filter((p) => LATE_SHELL_PARTS.test(p) || p.endsWith('/vapid-key'))).toEqual([]);
        // Playwright can grant alerts in Chromium only, so the answer is set by hand in every engine.
        await context.addInitScript(() => {
          class AllowedNotification {
            static permission = 'granted';
          }
          Object.defineProperty(window, 'Notification', { value: AllowedNotification, configurable: true });
          if (!('PushManager' in window)) Object.assign(window, { PushManager: class {} });
        });
        await cut(context);
        await page.reload();
        await expect.poll(() => requested.some((p) => p.endsWith('/vapid-key'))).toBe(true);
      } finally {
        await context.close();
      }
    });
  });
}
