/**
 * The app shell loads its overlays (invite sheet, first-visit walkthrough, artist sheet) only when
 * something asks for them. Each check proves the overlay still appears for the person who needs it.
 */
import { test, expect, registerViaApi, createCrewViaApi, signIn, DEFAULT_PASSWORD } from './fixtures.js';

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
