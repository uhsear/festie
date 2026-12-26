import type { Locator, Page } from '@playwright/test';

import { test, expect, DEFAULT_PASSWORD, FIXTURE_NOW, createCrewViaApi, joinFestivalViaApi, registerViaApi, signIn } from './fixtures.js';

const viewports = [
  { name: 'iphone-se', width: 320, height: 568 },
  { name: 'iphone-14', width: 390, height: 844 },
  { name: 'ipad', width: 768, height: 1024 },
  { name: 'laptop', width: 1024, height: 768 },
  { name: 'desktop', width: 1440, height: 900 },
] as const;

async function gotoSchedule(
  page: Page,
  app: { baseUrl: string },
  route: '/cards' | '/grid' = '/cards',
) {
  // The suite verifies settled layout, not entrance-animation keyframes. This
  // also avoids Chromium's screenshot animation fast-forward leaving
  // content-visibility/staggered cards in an unpainted first frame.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // The page fixture already starts the clock before the June fixture dates; freeze it
  // there so time-driven chrome renders the same in every screenshot.
  await page.clock.setFixedTime(FIXTURE_NOW);
  await page.goto(`${app.baseUrl}${route}`);
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('[data-testid="festival-select"]')).toHaveAttribute('data-festival-id', 'fest-1');

  if (route === '/cards') {
    await expect(page.locator('[data-testid="set-card"][data-artist="Alpha"]')).toBeVisible();
  } else {
    await expect(page.getByRole('region', { name: 'Schedule grid' })).toBeVisible();
  }

  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  // Give Chromium two painted frames after lazy route/content-visibility work.
  // Without this, the 320px grid intermittently captures blank chrome.
  await page.evaluate(
    () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  );
}

async function createJoinedUser(page: Page, app: { baseUrl: string }) {
  const username = `responsive_${Date.now()}`;
  await registerViaApi(page.context(), app, username);
  await joinFestivalViaApi(page.context(), app, 'fest-1');

  // The registration cookie would make /login redirect a signed-in user away, so
  // signIn clears it and signs in through the form. This exercises the same
  // profile-loading path that exposes pick controls.
  await signIn(page, app, username);
}

async function expectViewportScreenshot(page: Page, name: string) {
  // toHaveScreenshot's animation fast-forward drops composited chrome on the
  // grid route. The page already emulates reduced motion, so compare a raw
  // settled viewport capture and keep the same snapshot/update workflow.
  const image = await page.screenshot({ animations: 'allow', fullPage: false });
  expect(image).toMatchSnapshot(name, { maxDiffPixelRatio: 0.05 });
}

test.describe('responsive design', () => {
  for (const vp of viewports) {
    test(`card grid fills width at ${vp.name} (${vp.width}px)`, async ({ app, page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await gotoSchedule(page, app);

      const grid = page.locator('.card-grid');
      await expect(grid).toBeVisible();
      await expect(grid.locator('.set-card')).toHaveCount(3);

      const gridBox = await grid.boundingBox();
      expect(gridBox).toBeTruthy();
      expect(gridBox!.width).toBeGreaterThan(Math.min(vp.width * 0.7, 700));

      const firstCard = await grid.locator('.set-card').first().boundingBox();
      expect(firstCard).toBeTruthy();
      expect(firstCard!.width).toBeGreaterThan(200);
    });
  }

  for (const vp of viewports) {
    test(`no horizontal overflow at ${vp.name} (${vp.width}px)`, async ({ app, page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await gotoSchedule(page, app);

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflow).toBe(false);
    });
  }

  test('grid fits two stages without sideways scroll at 390px', async ({ app, page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoSchedule(page, app, '/grid');

    // Fixture day 1 has two stages, and the phone grid shows two columns at a time.
    const scroller = page.getByRole('region', { name: 'Schedule grid' });
    const { scrollWidth, clientWidth } = await scroller.evaluate((el) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    }));
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth + 1);
  });

  test('header stays above scrolled content', async ({ app, page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoSchedule(page, app);

    await page.locator('#main-content').evaluate((main) => {
      main.scrollTop = 500;
    });

    const header = page.locator('header').first();
    await expect(header).toBeVisible();
    const headerBox = await header.boundingBox();
    expect(headerBox).toBeTruthy();
    expect(headerBox!.y).toBeLessThanOrEqual(5);
  });

  test('header height stays constant while the page scrolls', async ({ app, page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoSchedule(page, app);

    const header = page.locator('header').first();
    const heightAt = async (top: number) => {
      await page.locator('#main-content').evaluate((main, y) => {
        main.scrollTop = y;
      }, top);
      await page.evaluate(
        () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
      );
      return (await header.boundingBox())!.height;
    };
    const rest = await heightAt(0);
    expect(await heightAt(120)).toBe(rest);
    expect(await heightAt(500)).toBe(rest);
  });

  test('the first set card starts in the top 300px at 390px', async ({ app, page }) => {
    // DP-33 acceptance: the view switcher, Filters, day rail and Group by share two chrome rows.
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoSchedule(page, app);

    const firstCard = await page.locator('.card-grid .set-card').first().boundingBox();
    expect(firstCard).toBeTruthy();
    expect(firstCard!.y).toBeLessThan(300);
  });

  // A phone held sideways: the tab bar is a rail on the right from 280px of height, and a bar at the bottom below that.
  for (const { width, height, rail } of [
    { width: 844, height: 390, rail: true },
    { width: 568, height: 320, rail: true },
    { width: 640, height: 260, rail: false },
  ]) {
    test(`tabs, SOS and the page share a ${width} by ${height} window without covering each other`, async ({ app, page }) => {
      await createJoinedUser(page, app);
      await createCrewViaApi(page.context(), app, 'Sideways crew');
      await page.setViewportSize({ width, height });
      await gotoSchedule(page, app);

      const bar = (await page.locator('[data-bottom-nav]').boundingBox())!;
      expect(bar.height > bar.width).toBe(rail);
      const sos = page.getByTestId('sos-control');
      await expect(sos).toBeVisible();
      const s = (await sos.boundingBox())!;
      expect(s.y + s.height).toBeLessThanOrEqual(height);
      const tabs = page.getByRole('navigation', { name: 'Primary' }).getByRole('link');
      await expect(tabs).toHaveCount(5);
      for (const tab of await tabs.all()) {
        const t = (await tab.boundingBox())!;
        expect(t.width).toBeGreaterThanOrEqual(44);
        expect(t.height).toBeGreaterThanOrEqual(44);
        const apart = rail ? t.y + t.height <= s.y + 0.5 : t.x + t.width <= s.x + 0.5;
        expect(apart, `a tab ${JSON.stringify(t)} runs under SOS ${JSON.stringify(s)}`).toBe(true);
      }
      // The page area ends where the tabs start, and nothing scrolls sideways.
      const area = (await page.locator('.main-content').boundingBox())!;
      expect(Math.round(rail ? area.x + area.width : area.y + area.height)).toBe(Math.round(rail ? bar.x : bar.y));
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    });
  }

  for (const [width, height] of [[844, 390], [568, 320]] as const) {
    test(`the first set card is on screen at ${width} by ${height}, and Filters still shows every control`, async ({ app, page }) => {
      await page.setViewportSize({ width, height });
      await gotoSchedule(page, app);
      expect((await page.locator('.card-grid .set-card').first().boundingBox())!.y).toBeLessThan(height - 44);

      await expect(page.getByRole('search')).toBeHidden();
      await page.getByRole('button', { name: /^Filters/ }).click();
      await expect(page.getByRole('search')).toBeVisible();
      await expect(page.getByRole('group', { name: 'Group by' })).toBeVisible();
      await expect(page.getByRole('group', { name: 'Filter by stage' })).toBeVisible();
    });
  }

  test('a search with no match scrolls with the open Filters panel in a 568 by 320 window', async ({ app, page }) => {
    await page.setViewportSize({ width: 568, height: 320 });
    await gotoSchedule(page, app);
    await page.getByRole('button', { name: /^Filters/ }).click();
    await page.getByRole('textbox', { name: 'Search festival artists' }).fill('zzzz');
    const message = page.getByRole('heading', { name: /No artist called/ });
    await expect(message).toBeAttached();

    // The wheel scrolls only what a finger can; scrollIntoView would also move a box that hides its overflow.
    const wheelTo = async (target: Locator, dy: number) => {
      await page.mouse.move(200, 200);
      await expect(async () => {
        await page.mouse.wheel(0, dy);
        await expect(target).toBeInViewport({ ratio: 1, timeout: 500 });
      }).toPass({ timeout: 8_000 });
    };
    await wheelTo(page.getByRole('button', { name: 'Clear all filters' }), 40);
    await wheelTo(message, 40);
    await wheelTo(page.locator('#main-content').getByRole('button', { name: 'Clear search' }), 40);
    await wheelTo(page.getByRole('search'), -80);
  });

  test('a link to an account section scrolls the page, not the shell, so the header stays on screen', async ({ app, page }) => {
    await createJoinedUser(page, app);
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`${app.baseUrl}/account#danger`);
    await expect(page.locator('#danger')).toBeInViewport();
    const shell = await page.locator('#app').evaluate((el) => ({ top: el.scrollTop, overflow: el.scrollHeight - el.clientHeight }));
    expect(shell).toEqual({ top: 0, overflow: 0 });
    expect((await page.locator('#app > header').boundingBox())!.y).toBe(0);
    await expect(page.getByRole('navigation', { name: 'Account sections' }).getByRole('link').last()).toBeInViewport({ ratio: 1 });
  });

  test('detail panel opens above schedule', async ({ app, page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoSchedule(page, app);

    const firstCard = page.locator('[data-testid="set-card"]').first();
    await firstCard.getByRole('button', { name: /^Alpha — / }).click();

    const drawer = page.locator('[aria-label="Set detail panel"]');
    await expect(drawer).toBeVisible();
    await page.getByRole('button', { name: 'Close detail panel' }).click();
    await expect(drawer).toHaveCount(0);
  });

  // At lg the detail opens as a right-hand side panel; the strip under a phone sheet must stay hidden.
  test('desktop detail panel is a full-height right side panel with no strip', async ({ app, page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoSchedule(page, app);

    const firstCard = page.locator('[data-testid="set-card"]').first();
    await firstCard.getByRole('button', { name: /^Alpha — / }).click();

    const drawer = page.locator('[aria-label="Set detail panel"]');
    await expect(drawer).toBeVisible();
    expect(await drawer.evaluate((el) => getComputedStyle(el, '::after').display)).toBe('none');

    // Visible fires on the first frame, while the panel is still off screen.
    await expect
      .poll(async () => {
        const b = await drawer.boundingBox();
        return b && Math.round(b.x + b.width);
      })
      .toBe(1440);
    const box = await drawer.boundingBox();
    expect(box).not.toBeNull();
    expect(Math.round(box!.y)).toBe(0);
    expect(Math.round(box!.height)).toBe(900);
  });

  test('priority buttons meet 44px minimum', async ({ app, page }) => {
    await createJoinedUser(page, app);
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoSchedule(page, app);

    const buttons = page.locator('.card-priority-btn');
    await expect(buttons).toHaveCount(9);

    // A fine pointer shows the trio on hover; the rest sit collapsed behind the chosen state.
    for (let card = 0; card < 2; card++) {
      const set = page.getByTestId('set-card').nth(card);
      await set.hover();
      for (let i = 0; i < 3; i++) {
        const box = await set.locator('.card-priority-btn').nth(i).boundingBox();
        expect(box).toBeTruthy();
        expect(box!.width).toBeGreaterThanOrEqual(44);
        expect(box!.height).toBeGreaterThanOrEqual(44);
      }
    }
  });

  test('search input fits within viewport at 320px', async ({ app, page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await gotoSchedule(page, app);

    // Below md the search folds behind the Filters toggle.
    await page.getByRole('button', { name: /^Filters/ }).click();
    const searchInput = page.getByLabel('Search festival artists');
    await expect(searchInput).toBeVisible();
    const box = await searchInput.boundingBox();
    expect(box).toBeTruthy();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(320);
  });

  for (const vp of viewports) {
    test(`cards view screenshot ${vp.name}`, async ({ app, page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await gotoSchedule(page, app);
      await expectViewportScreenshot(page, `cards-${vp.name}.png`);
    });

    test(`grid view screenshot ${vp.name}`, async ({ app, page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await gotoSchedule(page, app, '/grid');
      await expectViewportScreenshot(page, `grid-${vp.name}.png`);
    });
  }

  for (const width of [390, 768, 1024, 1280, 1920]) {
    test(`the lock screen image button is fully inside the grid at ${width}px`, async ({ app, page }) => {
      await page.setViewportSize({ width, height: 844 });
      await gotoSchedule(page, app, '/grid');
      const grid = await page.locator('.timeline-scroll').boundingBox();
      const button = await page.getByRole('button', { name: 'Lock screen image' }).boundingBox();
      expect(button!.x).toBeGreaterThanOrEqual(grid!.x);
      expect(button!.x + button!.width).toBeLessThanOrEqual(grid!.x + grid!.width);
    });
  }

  test('guest My Picks empty-state CTA is fully inside the viewport at 390 by 844', async ({ app, page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`${app.baseUrl}/picks`);
    const cta = page.getByRole('button', { name: 'Browse the lineup' });
    await expect(cta).toBeVisible();
    await cta.scrollIntoViewIfNeeded();
    const box = await cta.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.y).toBeGreaterThanOrEqual(0);
    expect(box!.y + box!.height).toBeLessThanOrEqual(844);
  });

  test('map runs edge to edge at 390 by 844', async ({ app, page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`${app.baseUrl}/map`);
    const map = page.getByRole('region', { name: /map with/i });
    await expect(map).toBeVisible();
    const box = await map.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBe(0);
    expect(box!.width).toBe(390);
  });
});

/** The "Confirm your email" notice comes only together with a page, so with a slow file it waits for the next one. */
async function changePageAndBack(page: Page) {
  for (const name of ['Picks', 'Lineup']) {
    await page.getByRole('link', { name }).first().tap();
    await expect(page.getByRole('link', { name }).first()).toHaveAttribute('aria-current', 'page');
  }
}

test.describe('responsive design, touch at 390 by 844', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('the first pick on /picks starts in the top 360px at 390px', async ({ app, page }) => {
    await createJoinedUser(page, app);
    await gotoSchedule(page, app);
    await changePageAndBack(page);
    // A new account sees the dismissible "Confirm your email" banner (#789), which pushes the page down about 63px.
    const banner = page.getByTestId('verify-email-banner');
    const send = await banner.getByRole('button', { name: 'Send link' }).boundingBox();
    const dismiss = await banner.getByRole('button', { name: 'Dismiss' }).boundingBox();
    // One row: the two buttons share a vertical centre.
    expect(Math.abs(send!.y + send!.height / 2 - (dismiss!.y + dismiss!.height / 2))).toBeLessThan(4);
    await banner.getByRole('button', { name: 'Dismiss' }).tap();
    await expect(banner).toBeHidden();
    const alpha = page.locator('[data-testid="set-card"][data-artist="Alpha"]');
    await alpha.getByRole('button', { name: /^Pick Alpha/ }).tap();
    await alpha.getByRole('button', { name: /^Must See: Alpha/ }).tap();
    await expect(alpha.getByRole('button', { name: /^Must See: Alpha.*Change priority/ })).toBeVisible();

    await page.getByRole('link', { name: 'Picks' }).tap();
    const firstRow = page.getByTestId('picks-plan-row').first();
    await expect(firstRow).toBeVisible();
    const box = await firstRow.boundingBox();
    expect(box).toBeTruthy();
    // The view tabs wrap to a second row so no label hides behind the filter button (#609); the first row now starts at 339.
    expect(box!.y).toBeLessThan(360);
  });
});

test.describe('email reminder on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('takes two lines of text at most and keeps 44px buttons', async ({ app, page }) => {
    // A short address: a long one wraps to a third line, which is fine.
    const username = `b${Date.now() % 1_000_000}`;
    await registerViaApi(page.context(), app, username);
    await signIn(page, app, username);
    await changePageAndBack(page);
    const banner = page.getByTestId('verify-email-banner');
    await expect(banner).toBeVisible();
    // 44px button row, 4px padding above and below, 1px border.
    expect((await banner.boundingBox())!.height).toBeLessThanOrEqual(54);
    for (const name of ['Send link', 'Dismiss']) {
      expect((await banner.getByRole('button', { name }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
  });
});
