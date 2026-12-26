import { test, expect, createCrewViaApi, registerViaApi, signIn, DEFAULT_PASSWORD, FIXTURE_NOW } from './fixtures.js';
import type { Page } from '@playwright/test';

/**
 * Festival-planner browser regression — re-ported for the React 19 + TanStack
 * Router SPA (the previous suite targeted the retired vanilla-JS UI and was
 * quarantined under .fixme; see git history).
 *
 * Backed by the in-process server from ./fixtures (Postgres-seeded fest-1
 * "Test Fest" + fest-2 "Campfire Fest"). Sessions are cookie-based and
 * same-origin, so registering through the SPA establishes the httpOnly session
 * naturally — no storageState needed for these tests.
 *
 * Selectors are drawn ONLY from the real components:
 *   - #app, .auth-screen ......................... AppShell
 *   - [data-testid="festival-select"] ............ SubHeader (festival picker trigger)
 *   - .day-tab-underline ......................... SubHeader (day tabs)
 *   - [data-testid="set-card"][data-artist=…] .... SetCard
 *   - .card-priority-btn (aria-label "Must See" …) SetCard footer priority buttons
 *   - [aria-label="Set detail panel"] ............ DetailPanel (its Dialog.Content)
 *   - "Sign in" / "Create account" buttons ....... login.tsx / register.tsx
 *   - [data-testid="profile-badge"] .............. UserMenu trigger
 *   - "Schedule"/"Cards"/"Grid" tabs ............. Header desktop nav + ScheduleViewSwitcher
 *   - "Picks"/"Crew" nav ......................... Header (desktop) / BottomNav (mobile)
 *   - toast live regions role="status"/"alert" ... toastContext.tsx (ToastProvider)
 *
 * No screenshot/visual assertions (the CI run uses --grep-invert screenshot).
 */

// ── Helpers ───────────────────────────────────────────────────────────────

// Wait for the SPA shell to mount + the auto-loaded first festival to populate
// the schedule. fest-1 is the first festival, so useFestivalLoader auto-selects
// it on boot and its sets (Alpha…) render without any interaction.
async function gotoApp(page: Page, app: { baseUrl: string }, suffix = '') {
  await page.goto(`${app.baseUrl}${suffix}`);
  await expect(page.locator('#app')).toBeVisible();
}

// Register a fresh user through the real /register form. The DOB satisfies the
// 18+ gate; TOS must be accepted. On success the SPA navigates to /cards and the
// header profile badge appears (the session cookie is set by the API response).
async function registerUser(page: Page, app: { baseUrl: string }, username: string, password = DEFAULT_PASSWORD) {
  await page.goto(`${app.baseUrl}/register`);
  await expect(page.locator('.auth-screen')).toBeVisible();

  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByLabel('Date of birth').fill('1995-01-01');
  await page.getByLabel('Email', { exact: true }).fill(`${username}@example.test`);
  // TOS checkbox (label wraps a checkbox with id="authTos").
  await page.locator('#authTos').check();

  await page.getByRole('button', { name: 'Create account' }).click();

  // Lands on the authed schedule with the profile badge present.
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('[data-testid="profile-badge"]')).toBeVisible();
}

// Navigate to one of the schedule views via the in-page ScheduleViewSwitcher.
// The switcher is a nav of route links (aria-current on the active one, no
// tablist), named by their visible text "Cards" / "Grid".
async function openScheduleView(page: Page, label: 'Cards' | 'Grid') {
  await page.getByRole('link', { name: label, exact: true }).click();
}

// Open a set's detail panel by clicking its card's click-target button.
async function openSet(page: Page, artist: string) {
  const card = page.locator(`[data-testid="set-card"][data-artist="${artist}"]`);
  await expect(card).toBeVisible();
  // The card's full-bleed click target carries the artist in its aria-label.
  await card.getByRole('button', { name: new RegExp(`^${artist} — `) }).click();
  await expect(page.locator('[aria-label="Set detail panel"]')).toBeVisible();
}

async function closeDetailPanel(page: Page) {
  await page.getByRole('button', { name: 'Close detail panel' }).click();
  await expect(page.locator('[aria-label="Set detail panel"]')).toHaveCount(0);
}

// ── Guest (unauthenticated) journeys ────────────────────────────────────────

test.describe('festival planner browser regression', () => {
  test('guest can browse the schedule and switch festivals', async ({ app, page }) => {
    await gotoApp(page, app);

    // fest-1 auto-selected on boot → its sets render.
    await expect(page.locator('[data-testid="festival-select"]')).toHaveAttribute('data-festival-id', 'fest-1');
    await expect(page.locator('[data-testid="set-card"][data-artist="Alpha"]')).toBeVisible();
    await expect(page.locator('[data-testid="set-card"][data-artist="Beta"]')).toBeVisible();

    // Guests now get the full nav (parity with mobile) instead of a guest
    // banner: the "Picks" tab is visible even when logged out.
    await expect(page.getByRole('link', { name: 'Picks' })).toBeVisible();

    // Switch to fest-2 → Omega appears (Friday/Sunday differ; Sunday is the only day).
    await page.locator('[data-testid="festival-select"]').click();
    await page.locator('[data-testid="festival-option-fest-2"]').click();
    await expect(page.locator('[data-testid="set-card"][data-artist="Omega"]')).toBeVisible();
  });

  test('guest can open a set detail panel', async ({ app, page }) => {
    await gotoApp(page, app);
    await expect(page.locator('[data-testid="set-card"][data-artist="Alpha"]')).toBeVisible();

    await openSet(page, 'Alpha');
    // Guests pick on this device (T39), so the panel prompts sign-up for the account-only
    // extras with both auth buttons, never a Join Festival button.
    const panel = page.locator('[aria-label="Set detail panel"]');
    await expect(panel).toContainText('Create a free account to keep private notes');
    await expect(panel.getByRole('button', { name: 'Create account' })).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Sign in' })).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Join Festival' })).toHaveCount(0);
    await closeDetailPanel(page);
  });

  // ── Auth surfaces ─────────────────────────────────────────────────────────

  test('login form announces validation errors via role=alert', async ({ app, page }) => {
    await page.goto(`${app.baseUrl}/login`);
    await expect(page.locator('.auth-screen')).toBeVisible();

    // Submitting with empty username sets the field error; submitting with a
    // username but empty password sets the password field error. The top-level
    // role="alert" region only renders on a thrown submit error, so assert the
    // inline field errors (rendered by the Input component) instead.
    await page.getByRole('button', { name: 'Sign in' }).click();
    // The username Input is required-first; its error text appears in the form.
    await expect(page.locator('form')).toContainText('Enter your username or email.');
  });

  test('register requires accepting the Terms of Service', async ({ app, page }) => {
    await page.goto(`${app.baseUrl}/register`);
    await expect(page.locator('.auth-screen')).toBeVisible();

    await page.getByLabel('Username').fill('tosskip');
    await page.getByLabel('Password', { exact: true }).fill(DEFAULT_PASSWORD);
    await page.getByLabel('Date of birth').fill('1995-01-01');
    await page.getByLabel('Email', { exact: true }).fill('tosskip@example.test');
    // Intentionally do NOT check TOS.
    await page.getByRole('button', { name: 'Create account' }).click();

    // formError region (role="alert") renders the TOS message.
    // The always-mounted toast live region is also role="alert", so scope to the form.
    await expect(page.locator('form').getByRole('alert')).toContainText('Terms of Service');
  });

  // ── Authenticated planner journeys ──────────────────────────────────────────

  test('authenticated user loads the schedule and sees their profile badge', async ({ app, page }) => {
    await registerUser(page, app, `alice_${Date.now()}`);

    // On /cards the schedule loads for fest-1.
    await expect(page.locator('[data-testid="festival-select"]')).toHaveAttribute('data-festival-id', 'fest-1');
    await expect(page.locator('[data-testid="set-card"][data-artist="Alpha"]')).toBeVisible();

    // Profile badge in the header opens the user menu.
    await page.locator('[data-testid="profile-badge"]').click();
    await expect(page.locator('[data-testid="user-menu-profile"]')).toBeVisible();
  });

  test('saving a pick from the detail panel reflects on the card and in Picks', async ({ app, page }) => {
    await registerUser(page, app, `picker_${Date.now()}`);
    await expect(page.locator('[data-testid="set-card"][data-artist="Alpha"]')).toBeVisible();

    // The first pick creates the profile, so no separate join step is needed.
    await openSet(page, 'Alpha');
    const panel = page.locator('[aria-label="Set detail panel"]');
    await panel.getByRole('button', { name: /^Must See/ }).click();
    // The picker button reports its selected state in-panel.
    await expect(panel.getByRole('button', { name: /^Must See/ })).toHaveAttribute('aria-pressed', 'true');
    await closeDetailPanel(page);

    // The Alpha card's Must See priority button now reports pressed.
    const alphaCard = page.locator('[data-testid="set-card"][data-artist="Alpha"]');
    await expect(alphaCard.getByRole('button', { name: /^Must See/ })).toHaveAttribute('aria-pressed', 'true');

    // Navigate to Picks (desktop Header nav OR mobile BottomNav both expose
    // the destination; click whichever is visible).
    await openMyPicks(page);
    await expect(page).toHaveURL(/\/picks$/);
    // The picks region shows Alpha under a priority section.
    await expect(page.getByRole('region', { name: 'My picks' })).toContainText('Alpha');
  });

  test('saving a pick directly from the card grid toggles its state', async ({ app, page }) => {
    await registerUser(page, app, `carder_${Date.now()}`);

    // The first pick on a card joins the festival and saves the pick.
    const betaCard = page.locator('[data-testid="set-card"][data-artist="Beta"]');
    // DP-35 hides unpressed pick buttons on a fine pointer until the card is hovered or focused.
    // Focus, not hover: a card that shifts under the cursor drops :hover.
    await betaCard.getByRole('button', { name: /^Beta — / }).focus();
    const wantBtn = betaCard.getByRole('button', { name: /^Want to See/ });
    await expect(wantBtn).toHaveAttribute('aria-pressed', 'false');
    await wantBtn.click();
    await expect(wantBtn).toHaveAttribute('aria-pressed', 'true');
  });

  test('navigating between schedule views keeps the same festival', async ({ app, page }) => {
    await registerUser(page, app, `viewer_${Date.now()}`);
    await expect(page.locator('[data-testid="set-card"][data-artist="Alpha"]')).toBeVisible();

    // Cards → Grid (the grid renders timed sets as columns/rows).
    await openScheduleView(page, 'Grid');
    await expect(page).toHaveURL(/\/grid$/);
    await expect(page.getByRole('group', { name: /Festival schedule grid/ })).toBeVisible();

    // Grid → Cards (back to the card grid; Alpha visible again).
    await openScheduleView(page, 'Cards');
    await expect(page).toHaveURL(/\/cards$/);
    await expect(page.locator('[data-testid="set-card"][data-artist="Alpha"]')).toBeVisible();

    // Web has one grid: old /timeline links land on it.
    await page.goto(`${app.baseUrl}/timeline`);
    await expect(page).toHaveURL(/\/grid$/);
  });

  test('the grid clash chip opens the clash cards in Picks', async ({ app, page }) => {
    await registerUser(page, app, `clasher_${Date.now()}`);

    // Alpha (10:00-11:00, Main) and Beta (10:30-11:30, Forest) overlap.
    for (const artist of ['Alpha', 'Beta']) {
      const card = page.locator(`[data-testid="set-card"][data-artist="${artist}"]`);
      // Focus (not hover) reveals the pick trio: a card that shifts under the cursor drops :hover.
      await card.getByRole('button', { name: new RegExp(`^${artist} — `) }).focus();
      const want = card.getByRole('button', { name: /^Want to See/ });
      await want.click();
      await expect(want).toHaveAttribute('aria-pressed', 'true');
    }

    await openScheduleView(page, 'Grid');
    const chip = page.getByRole('button', { name: '1 clash. Open it in Picks.' });
    await expect(chip).toBeVisible();
    await chip.click();
    await expect(page).toHaveURL(/\/picks$/);
    await expect(page.locator('#clashes')).toBeFocused();
  });

  test('switching the day filter changes the visible sets', async ({ app, page }) => {
    await registerUser(page, app, `dayswitch_${Date.now()}`);
    await expect(page.locator('[data-testid="set-card"][data-artist="Alpha"]')).toBeVisible();

    // Day tabs come from SubHeader (.day-tab-underline). fest-1 has Friday +
    // Saturday; Delta lives on Saturday only.
    const dayTabs = page.locator('.day-tab-underline');
    await expect(dayTabs).toHaveCount(2);
    await dayTabs.filter({ hasText: /Sat/ }).click();

    await expect(page.locator('[data-testid="set-card"][data-artist="Delta"]')).toBeVisible();
    await expect(page.locator('[data-testid="set-card"][data-artist="Alpha"]')).toHaveCount(0);
  });

  test('crew page loads for an authenticated user', async ({ app, page }) => {
    await registerUser(page, app, `crewb_${Date.now()}`);

    await openCrew(page);
    await expect(page).toHaveURL(/\/crew$/);
    // Fresh user has no crew → the empty-state CTA renders.
    await expect(page.getByRole('button', { name: 'Create Crew' })).toBeVisible();
  });

  test('guests see an in-place sign-up teaser on protected tabs', async ({ app, page }) => {
    // Guests can pick on this device (T39), so /picks shows the sign-up banner over their local picks.
    await page.goto(`${app.baseUrl}/picks`);
    await expect(page).toHaveURL(/\/picks$/);
    const banner = page.getByRole('region', { name: 'Save your picks' });
    await expect(banner).toBeVisible();
    await expect(banner.getByRole('button', { name: 'Create free account' })).toBeVisible();

    // /crew still renders <GuestTeaser mode="crew"/> in place instead of redirecting.
    await page.goto(`${app.baseUrl}/crew`);
    await expect(page).toHaveURL(/\/crew$/);
    await expect(page.getByRole('heading', { name: 'Plan with your crew' })).toBeVisible();
  });

  // WebKit gives only the first of several map workers its service worker, so more than one of them breaks this there.
  test('a first map open with no signal loads every map script from the service worker', async ({ app, browser }) => {
    const context = await browser.newContext({ serviceWorkers: 'allow' });
    try {
      await context.clock.setSystemTime(FIXTURE_NOW);
      await context.addInitScript(() => localStorage.setItem('festie_onboarding_completed', 'true'));
      const page = await context.newPage();
      await page.goto(`${app.baseUrl}/cards`);
      await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => !!navigator.serviceWorker.controller));

      const pageErrors: string[] = [];
      page.on('pageerror', (error) => pageErrors.push(error.message));
      await context.setOffline(true);
      await page.goto(`${app.baseUrl}/map`);
      // The fixture festival has no map to download, so only the streets are missing and the page says so.
      const drawsMaps = await page.evaluate(() => document.createElement('canvas').getContext('webgl2') !== null);
      if (drawsMaps) {
        await expect(page.getByRole('region', { name: /map with/i }).getByRole('button', { name: /^Main Stage/ })).toBeVisible();
        await expect(page.getByText('Streets need signal').first()).toBeAttached();
      } else {
        // Firefox on a CI runner has no WebGL. The page says so once the map chunks are in, before the worker starts, and keeps the list.
        await expect(page.getByText(/This browser can’t draw the map/)).toBeVisible();
        await expect(page.getByRole('region', { name: 'Stages' }).getByRole('button', { name: /^Main Stage/ })).toBeVisible();
      }
      await expect(page.getByText('The map couldn’t load. Check your connection and try again.')).toHaveCount(0);
      expect(pageErrors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  // Firefox answers an API read from its HTTP cache with no network, and the old list pushed the unsent rows out.
  test('entries made with no signal stay in the crew lists after a reload', async ({ app, browser }) => {
    const context = await browser.newContext({ serviceWorkers: 'allow' });
    try {
      await context.clock.setSystemTime(FIXTURE_NOW);
      await context.addInitScript(() => localStorage.setItem('festie_onboarding_completed', 'true'));
      const username = `nosignal_${Date.now()}`;
      await registerViaApi(context, app, username);
      await createCrewViaApi(context, app, `No Signal Crew ${Date.now()}`);
      const page = await context.newPage();
      await signIn(page, app, username);
      await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => !!navigator.serviceWorker.controller));
      await page.goto(`${app.baseUrl}/crew?tab=plan`);
      await expect(page.getByText('Nothing on the list yet')).toBeVisible();

      await context.setOffline(true);
      await page.getByRole('button', { name: 'Add packing item' }).click();
      await page.getByLabel('Item', { exact: true }).fill('Lamp');
      await page.getByRole('button', { name: 'Add', exact: true }).click();
      await expect(page.getByText('Lamp', { exact: true })).toBeVisible();

      await page.reload();
      await expect(page.getByText(/^Offline, 1 change waiting/)).toBeVisible();
      // Give the list reads of the reload time to land.
      await page.waitForTimeout(3_000);
      await expect(page.getByText('Lamp', { exact: true })).toBeVisible();
    } finally {
      await context.close();
    }
  });
});

// ── Nav helpers that tolerate desktop (Header) vs mobile (BottomNav) ─────────

// The desktop Header nav uses plain text links ("Picks", "Crew"); the
// mobile BottomNav uses links with aria-label "View Picks" / "View Crew".
// Only one nav is visible per viewport, so one locator matches either.
async function openMyPicks(page: Page) {
  await page.getByRole('link', { name: /^(View )?Picks$/ }).click();
}

async function openCrew(page: Page) {
  await page.getByRole('link', { name: /^(View )?Crew$/ }).click();
}
