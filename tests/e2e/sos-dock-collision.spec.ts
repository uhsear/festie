/**
 * FU-P4: the persistent SOS control sits in the tab row and keeps clear of everything that floats near
 * it: toasts, the /grid Now button, and the map's dock, place card and guide. Each check opens the
 * screen with the control showing and asserts the two boxes do not intersect.
 */
import type { Browser, BrowserContext, Locator, Page } from '@playwright/test';

import { test, expect, registerViaApi, createCrewViaApi, openUserContext, signIn, API_HEADERS, FIXTURE_NOW } from './fixtures.js';

type Box = { x: number; y: number; width: number; height: number };

async function boxOf(locator: Locator): Promise<Box> {
  await expect(locator).toBeVisible();
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  return box!;
}

function intersects(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

async function expectClearOfDock(page: Page, thing: Locator, name: string) {
  const dock = await boxOf(page.getByTestId('sos-control'));
  const box = await boxOf(thing);
  expect(intersects(dock, box), `${name} ${JSON.stringify(box)} overlaps the SOS dock ${JSON.stringify(dock)}`).toBe(false);
}

async function signedInWithCrew(page: Page, app: { baseUrl: string }, prefix: string) {
  const username = `${prefix}_${Date.now()}`;
  await registerViaApi(page.context(), app, username);
  await createCrewViaApi(page.context(), app, `${prefix} crew ${Date.now()}`);
  await signIn(page, app, username);
  await page.emulateMedia({ reducedMotion: 'reduce' });
}

for (const viewport of [
  { name: 'phone', width: 390, height: 844 },
  { name: 'small phone', width: 320, height: 568 },
  { name: 'sideways phone', width: 844, height: 390 },
  { name: 'desktop', width: 1440, height: 900 },
]) {
  test.describe(`SOS dock collisions at ${viewport.name}`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    test('a toast stacks above the dock', async ({ app, page }) => {
      await signedInWithCrew(page, app, 'sostoast');
      await page.goto(`${app.baseUrl}/crew?tab=find`);
      await page.getByRole('switch', { name: 'Lock crew' }).click();
      const toast = page.getByRole('region', { name: 'Notifications' });
      await expectClearOfDock(page, toast, 'the toast');
    });

    test('the /grid Now button stacks above the dock', async ({ app, page }) => {
      // Inside Friday of the fixture festival, so the grid draws its now line and the jump button.
      await page.clock.setFixedTime(new Date('2026-06-05T10:30:00'));
      await signedInWithCrew(page, app, 'sosnow');
      // The dock needs the active crew, which only the crew and map screens load today (a hard load of
      // /grid has no dock). Reach the grid by in-app navigation instead.
      await page.goto(`${app.baseUrl}/crew`);
      await expect(page.getByTestId('sos-control')).toBeVisible();
      await page.getByRole('link', { name: 'Lineup' }).first().click();
      await page.getByRole('navigation', { name: 'Schedule view' }).getByRole('link', { name: 'Grid' }).click();
      await expect(page.getByRole('region', { name: 'Schedule grid' })).toBeVisible();
      const nowButton = page.getByRole('button', { name: /^Jump to now/ });
      await expectClearOfDock(page, nowButton, 'the Now button');
      const now = await boxOf(nowButton);
      const pill = await boxOf(page.getByRole('button', { name: 'Zoom in' }).locator('..'));
      expect(intersects(now, pill), `the Now button ${JSON.stringify(now)} overlaps the zoom pill ${JSON.stringify(pill)}`).toBe(false);
    });

    test('the page area runs down to the tab bar or the window edge, with SOS on screen', async ({ app, page }) => {
      await signedInWithCrew(page, app, 'sospage');
      await page.goto(`${app.baseUrl}/crew`);
      const dock = await boxOf(page.getByTestId('sos-control'));
      expect(dock.width).toBeGreaterThanOrEqual(56);
      expect(dock.height).toBeGreaterThanOrEqual(56);
      expect(dock.x + dock.width).toBeLessThanOrEqual(viewport.width);
      expect(dock.y + dock.height).toBeLessThanOrEqual(viewport.height);
      const area = await boxOf(page.locator('.main-content'));
      const bar = await page.locator('[data-bottom-nav]').boundingBox();
      // Held sideways, the tab bar is a rail on the right: the area ends at the rail and at the window's lower edge.
      const rail = !!bar && bar.height > bar.width;
      expect(rail).toBe(viewport.name === 'sideways phone');
      expect(Math.round(area.x + area.width)).toBe(Math.round(rail ? bar.x : viewport.width));
      expect(Math.round(area.y + area.height)).toBe(Math.round(rail ? viewport.height : (bar?.y ?? viewport.height)));
    });

    test('the dock of the map, its place card and the guide keep out of SOS', async ({ app, page }) => {
      // "Guide me" needs a position.
      await page.context().grantPermissions(['geolocation']);
      await page.context().setGeolocation({ latitude: 41.8801, longitude: -87.62, accuracy: 8 });
      await signedInWithCrew(page, app, 'sosmap');
      // The confirm-email notice stands over the map from the second page on.
      await page.goto(`${app.baseUrl}/crew`);
      await page.getByRole('link', { name: 'Map', exact: true }).first().click();
      await expect(page.getByTestId('verify-email-banner')).toBeVisible();
      const map = page.getByRole('region', { name: /map with/i });
      await expect(map).toBeVisible();
      const dock = page.getByRole('region', { name: 'Find on the map' });
      await expectClearOfDock(page, dock, 'the dock of the map');

      await map.getByRole('button', { name: /^Main Stage/ }).click();
      const guideMe = dock.getByRole('button', { name: 'Guide me' });
      await expect(guideMe).toBeVisible();
      await expectClearOfDock(page, dock, 'the place card');

      await guideMe.click();
      await expectClearOfDock(page, page.getByTestId('guide-dock'), 'the guide');
    });
  });
}

for (const [width, height] of [[390, 844], [320, 568], [844, 390], [568, 320]] as const) {
  test(`three failed sends leave Send SOS clear of the toasts at ${width}x${height}`, async ({ app, page }) => {
    await page.setViewportSize({ width, height });
    await signedInWithCrew(page, app, 'sosfail');
    await page.goto(`${app.baseUrl}/crew`);
    await page.getByTestId('sos-control').press('Enter');
    await page.route('**/api/v1/crews/*/sos', (route) => route.abort());
    const send = page.getByRole('dialog', { name: /^Send an SOS to / }).getByRole('button', { name: 'Send SOS' });
    const stack = page.locator('[data-toast-host]');
    for (let attempt = 1; attempt <= 3; attempt++) {
      const failed = page.waitForEvent('requestfailed', (request) => request.url().endsWith('/sos'));
      await send.click();
      await failed;
      // A new try takes the message of the last failed one away, so one message stands.
      await expect(stack.locator('> div')).toHaveCount(1);
      const button = await boxOf(send);
      const toasts = await boxOf(stack);
      expect(intersects(button, toasts), `Send SOS ${JSON.stringify(button)} is under the toasts ${JSON.stringify(toasts)}`).toBe(false);
    }
  });
}

test('an open SOS dialog and its message survive a resize across the desktop breakpoint', async ({ app, page }) => {
  await page.setViewportSize({ width: 820, height: 1180 });
  await signedInWithCrew(page, app, 'sosturn');
  await page.goto(`${app.baseUrl}/crew`);
  await expect(page.locator('[data-bottom-nav]').getByTestId('sos-control')).toBeVisible();
  await page.getByTestId('sos-control').press('Enter');
  const dialog = page.getByRole('dialog', { name: /^Send an SOS to / });
  await dialog.getByRole('textbox').fill('By the main gate');

  for (const [width, slot] of [[1180, 'header'], [820, '[data-bottom-nav]']] as const) {
    await page.setViewportSize({ width, height: 820 });
    await expect(page.locator(slot).getByTestId('sos-control')).toBeVisible();
    await expect(dialog.getByRole('textbox')).toHaveValue('By the main gate');
  }
});

/** Shows the bar of a new version. The first change can be the first install, which it ignores. */
async function showUpdateBar(page: Page) {
  await page.evaluate(() => {
    for (let i = 0; i < 2; i++) navigator.serviceWorker.dispatchEvent(new Event('controllerchange'));
  });
}

/** What lies over the SOS button, or "the edge of the window", on a grid of points. Behind its round corners is its own slot. */
const coveredBy = (button: Locator) =>
  button.evaluate((el) => {
    const { left, top, width, height } = el.getBoundingClientRect();
    const covers = new Set<string>();
    for (let i = 1; i < 12; i++) {
      for (let j = 1; j < 12; j++) {
        const hit = document.elementFromPoint(left + (width * i) / 12, top + (height * j) / 12);
        if (!hit?.closest('[data-sos]')) covers.add(hit ? `${hit.tagName} ${hit.textContent?.slice(0, 40)}` : 'the edge of the window');
      }
    }
    return [...covers];
  });

for (const [width, height] of [[320, 568], [390, 700], [568, 320]] as const) {
  test(`nothing covers an SOS from a very long name at ${width}x${height} and 200% text`, async ({ app, page }) => {
    await page.setViewportSize({ width, height });
    await signedInWithCrew(page, app, 'soslong');
    const long = { username: 'Maximiliana-Alexandrina von Hohenberg-So', raisedAt: FIXTURE_NOW.toISOString(), seenBy: [] };
    let arrive = () => {};
    const arrived = new Promise<void>((resolve) => (arrive = resolve));
    await page.route('**/api/v1/crews/*/sos', async (route) => {
      await arrived;
      const crewId = route.request().url().split('/').at(-2);
      await route.fulfill({ json: { data: { sos: [{ ...long, crewId, userId: 'm' }, { ...long, crewId, userId: 'b', username: 'Ben' }] }, error: null } });
    });
    await page.addInitScript(() => {
      document.addEventListener('readystatechange', () => (document.documentElement.style.fontSize = '200%'));
    });
    await page.goto(`${app.baseUrl}/crew?tab=find`);
    const lock = page.getByRole('switch', { name: 'Lock crew' });
    const toast = page.locator('[data-toast-host]');
    const updateBar = page.locator('.update-bar');
    await expect(lock).toBeVisible();
    await showUpdateBar(page);
    await expect(updateBar).toBeVisible();
    await lock.press('Space');
    await expect(toast).toBeVisible();
    arrive();

    const button = page.locator('[data-sos] button');
    // The words of the button stand only on the first card, never on the pill that follows.
    const card = button.filter({ hasText: 'Open Crew' });
    const box = await boxOf(card);
    expect(await coveredBy(card)).toEqual([]);
    await expect(toast, 'the toast ended before the check').toBeVisible();
    await expect(updateBar).toBeHidden();
    expect(box.height, 'the text is not at 200%').toBeGreaterThan(200);
    const bar = await boxOf(page.locator('[data-bottom-nav]'));
    // Held sideways, the tab bar is a rail on the right.
    expect(box.y + box.height, 'the card runs off the page').toBeLessThanOrEqual(bar.height > bar.width ? height : bar.y);

    await expect(card).toHaveCount(0, { timeout: 10_000 });
    await lock.press('Space');
    await expect(toast).toBeVisible();
    expect(await coveredBy(button)).toEqual([]);
    await expect(updateBar).toBeHidden();
  });
}

/** Two people in one crew. `page` is signed in as the first, with large text. `sos` calls the crew as either of them. */
async function crewOfTwo(page: Page, browser: Browser, app: { baseUrl: string }, prefix: string, text = '200%') {
  const username = `${prefix}_${Date.now()}`;
  await registerViaApi(page.context(), app, username);
  const crew = await createCrewViaApi(page.context(), app, `${prefix} crew ${Date.now()}`);
  const friend = await openUserContext(browser);
  await registerViaApi(friend, app, `maximiliana_${Date.now()}`);
  const post = async (context: BrowserContext, path: string, data: object = {}) => {
    const res = await context.request.post(`${app.baseUrl}/api/v1/crews/${path}`, { headers: API_HEADERS, data });
    expect(res.ok(), `${path} failed (${res.status()})`).toBe(true);
  };
  await post(friend, 'join', { inviteCode: crew.inviteCode });
  await signIn(page, app, username);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript((size) => {
    document.addEventListener('readystatechange', () => (document.documentElement.style.fontSize = size));
  }, text);
  return {
    username,
    friend,
    sos: (context: BrowserContext, path = '') => post(context, `${crew.id}/sos${path}`),
    /** Who has an active SOS on the server. */
    raisers: async () => {
      const res = await friend.request.get(`${app.baseUrl}/api/v1/crews/${crew.id}/sos`);
      const { data } = (await res.json()) as { data: { sos: { username: string }[] } };
      return data.sos.map((entry) => entry.username);
    },
  };
}

/** A tap where the finger lands, whatever lies there. `click()` would wait until the button is free. */
async function tapMiddle(page: Page, button: Locator) {
  const box = await boxOf(button);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

/** The part of a dialog button that takes a tap, at the best of all scroll positions, because a person scrolls until it shows. */
const reachOf = (button: Locator) =>
  button.evaluate((el) => {
    const card = el.closest('[role="dialog"]')!;
    let best = 0;
    let bestAt = 0;
    for (let at = 0; at <= card.scrollHeight - card.clientHeight + 10; at += 10) {
      card.scrollTop = at;
      const { left, top, width: w, height: h } = el.getBoundingClientRect();
      let points = 0;
      for (let i = 1; i < 12; i++) for (let j = 1; j < 12; j++) if (el.contains(document.elementFromPoint(left + (w * i) / 12, top + (h * j) / 12))) points++;
      if (points / 121 > best) [best, bestAt] = [points / 121, at];
    }
    card.scrollTop = bestAt;
    return best;
  });

for (const [width, height] of [[320, 568], [568, 320]] as const) {
  test(`a friend's SOS does not take the tap on Send SOS at ${width}x${height} and 200% text`, async ({ app, page, browser }) => {
    await page.setViewportSize({ width, height });
    const crew = await crewOfTwo(page, browser, app, 'sostap');
    await page.goto(`${app.baseUrl}/crew`);
    await page.getByTestId('sos-control').press('Enter');
    const send = page.getByRole('dialog', { name: /^Send an SOS to / }).getByRole('button', { name: 'Send SOS' });
    await expect(send).toBeVisible();
    await crew.sos(crew.friend);
    await expect(page.locator('[data-sos] button')).toBeVisible();
    // By its role, so it is found only where a screen reader finds it: outside the part that the dialog hides.
    await expect(page.getByRole('alert').filter({ hasText: 'needs help' })).toHaveCount(1);
    await send.scrollIntoViewIfNeeded();
    await tapMiddle(page, send);
    await expect.poll(crew.raisers).toContain(crew.username);
    await crew.friend.close();
  });
}

const OVERLAYS: {
  name: string;
  path: string;
  size?: { width: number; height: number };
  firstVisit?: boolean;
  open: (page: Page) => Promise<unknown>;
  overlay: (page: Page) => Locator;
}[] = [
  {
    name: 'the sign-out question',
    path: '/crew',
    open: async (page) => {
      await page.getByTestId('profile-badge').click();
      await page.getByRole('button', { name: 'Sign out' }).click();
    },
    overlay: (page) => page.getByRole('dialog', { name: 'Sign out' }),
  },
  { name: 'the profile menu', path: '/crew', open: (page) => page.getByTestId('profile-badge').click(), overlay: (page) => page.locator('.user-menu-panel') },
  {
    name: 'the set sheet',
    path: '/cards',
    open: (page) => page.getByRole('button', { name: /^Alpha — Main Stage/ }).press('Enter'),
    overlay: (page) => page.locator('[data-sheet="side"]'),
  },
  {
    name: 'the menu of a member',
    path: '/crew?tab=members',
    open: (page) => page.getByRole('button', { name: /^Report or block: / }).click(),
    overlay: (page) => page.getByRole('menu'),
  },
  {
    name: 'the crew list',
    path: '/crew',
    open: (page) => page.getByRole('button', { name: /^Select crew/ }).click(),
    overlay: (page) => page.getByRole('dialog', { name: 'Switch crew' }),
  },
  {
    name: 'the crew list of a scrolled page',
    path: '/crew',
    size: { width: 1280, height: 800 },
    open: async (page) => {
      await page.getByRole('button', { name: /^Select crew/ }).click();
      const main = page.locator('#main-content');
      // The top of the list is then at the top of the page, where the first card of an SOS lies.
      const [list, area] = [await boxOf(page.getByRole('dialog', { name: 'Switch crew' })), await boxOf(main)];
      const by = Math.floor(list.y - area.y);
      expect(await main.evaluate((el, top) => (el.scrollTop = top), by).then(() => main.evaluate((el) => el.scrollTop)), 'the page does not scroll').toBe(by);
    },
    overlay: (page) => page.getByRole('dialog', { name: 'Switch crew' }),
  },
  {
    name: 'the walkthrough of a first visit',
    path: '/cards',
    firstVisit: true,
    open: async () => {},
    overlay: (page) => page.getByRole('dialog', { name: 'Welcome to Festie' }).locator('[data-toast-modal]'),
  },
];
for (const { name, path, size = { width: 320, height: 568 }, firstVisit, open, overlay } of OVERLAYS) {
  test(`an SOS stays under ${name}, and works when that closes`, async ({ app, page, browser }) => {
    await page.setViewportSize(size);
    const crew = await crewOfTwo(page, browser, app, 'sosunder');
    if (firstVisit) await page.addInitScript(() => localStorage.removeItem('festie_onboarding_completed'));
    await page.goto(app.baseUrl + path);
    await expect(page.getByTestId('sos-control')).toBeVisible();
    await open(page);
    await expect(overlay(page)).toBeVisible();
    await crew.sos(crew.friend);
    const button = page.locator('[data-sos] button');
    await expect(button).toBeVisible();
    const taken = await overlay(page).evaluate((el) => {
      const { left, top, width, height } = el.getBoundingClientRect();
      let points = 0;
      for (let i = 1; i < 20; i++) {
        for (let j = 1; j < 20; j++) {
          if (document.elementFromPoint(left + (width * i) / 20, top + (height * j) / 20)?.closest('[data-sos]')) points++;
        }
      }
      return points;
    });
    expect(taken, 'points of it that the SOS takes').toBe(0);
    await page.keyboard.press('Escape');
    await expect(overlay(page)).toHaveCount(0);
    expect(await coveredBy(button)).toEqual([]);
    await tapMiddle(page, button);
    // The page shows the SOS and then takes `sos` out of the address, which leaves the tab that the SOS opened.
    await expect(page).toHaveURL(/\/crew\?.*(sos=|tab=find)/);
    await crew.friend.close();
  });
}

for (const [width, height] of [[320, 568], [568, 320]] as const) {
  test(`the whole button that ends an SOS can be reached at ${width}x${height} and 200% text`, async ({ app, page, browser }) => {
    await page.setViewportSize({ width, height });
    const crew = await crewOfTwo(page, browser, app, 'sossafe');
    await crew.sos(crew.friend);
    await crew.sos(page.context());
    await page.goto(`${app.baseUrl}/crew?tab=find`);
    for (const [open, end] of [[/^Mark .* resolved$/, 'Mark resolved'], [/^I'm safe/, "I'm safe"]] as const) {
      await page.getByTestId('sos-banner').getByRole('button', { name: open }).press('Enter');
      const dialog = page.getByRole('dialog');
      const act = dialog.getByRole('button', { name: end });
      await expect(act).toBeVisible();
      expect(await reachOf(act), `the part of "${end}" that takes a tap`).toBeGreaterThan(0.95); // The rest is outside its round corners.
      await tapMiddle(page, act);
      await expect(dialog).toHaveCount(0);
    }
    expect(await crew.raisers()).toEqual([]);
    await crew.friend.close();
  });
}

for (const text of ['150%', '200%']) {
  test(`the message of a failed try leaves the buttons of an SOS question free at 320x568 and ${text} text`, async ({ app, page, browser }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    const crew = await crewOfTwo(page, browser, app, 'sosfree', text);
    const toast = page.locator('[data-toast-host] > div');
    const fail = async (act: string) => {
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('button', { name: act }).press('Enter');
      await expect(toast).toHaveCount(1);
      for (const name of [act, 'Cancel']) {
        expect(await reachOf(dialog.getByRole('button', { name })), `the part of "${name}" that takes a tap`).toBeGreaterThan(0.95);
      }
      await expect(toast, 'the message ended before the check').toHaveCount(1);
    };

    await page.goto(`${app.baseUrl}/crew?tab=find`);
    await page.route('**/api/v1/crews/*/sos', (route) => (route.request().method() === 'POST' ? route.abort() : route.fallback()));
    await page.getByTestId('sos-control').press('Enter');
    await fail('Send SOS');

    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await crew.sos(page.context());
    await expect(toast).toHaveCount(0, { timeout: 15_000 });
    await page.route('**/api/v1/crews/*/sos/clear', (route) => route.abort());
    await page.getByTestId('sos-banner').getByRole('button', { name: /^I'm safe/ }).press('Enter');
    await fail("I'm safe");
    await crew.friend.close();
  });
}

test('a second SOS under an open dialog is announced too', async ({ app, page, browser }) => {
  const crew = await crewOfTwo(page, browser, app, 'sossecond');
  await crew.sos(page.context());
  await page.goto(`${app.baseUrl}/crew`);
  await expect(page.locator('[data-sos]')).toBeVisible();
  await page.getByTestId('profile-badge').click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('dialog', { name: 'Sign out' })).toBeVisible();
  await crew.sos(crew.friend);
  // By its role, so it is found only where a screen reader finds it: outside the part that the dialog hides.
  await expect(page.getByRole('alert').filter({ hasText: 'need help' })).toHaveCount(1);
  await crew.friend.close();
});

test('the bar of a new version waits for the end of an SOS', async ({ app, page }) => {
  const username = `soswait_${Date.now()}`;
  await registerViaApi(page.context(), app, username);
  const crew = await createCrewViaApi(page.context(), app, `soswait crew ${Date.now()}`);
  await signIn(page, app, username);
  await page.goto(`${app.baseUrl}/crew`);
  await expect(page.getByTestId('sos-control')).toBeVisible();
  await showUpdateBar(page);
  const updateBar = page.locator('.update-bar');
  await expect(updateBar).toBeVisible();
  const send = async (path: string) => {
    const res = await page.request.post(`${app.baseUrl}/api/v1/crews/${crew.id}/${path}`, { headers: { 'content-type': 'application/json', 'x-festie-request': '1' }, data: {} });
    expect(res.ok(), `${path} failed (${res.status()})`).toBe(true);
  };
  await send('sos');
  await expect(page.locator('[data-sos]')).toBeVisible();
  await expect(updateBar).toBeHidden();
  await send('sos/clear');
  await expect(page.locator('[data-sos]')).toHaveCount(0);
  await expect(updateBar).toBeVisible();
});

test('Connect to download has no ground of its own while there is no signal', async ({ app, page }) => {
  await signedInWithCrew(page, app, 'soschip');
  await page.goto(`${app.baseUrl}/crew`);
  await expect(page.getByTestId('sos-control')).toBeVisible();
  await page.context().setOffline(true);
  const chip = page.getByRole('button', { name: 'Connect to download' });
  await expect(chip).toBeDisabled();
  await expect(chip).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await page.context().setOffline(false);
});

for (const width of [1024, 1279, 1280, 1366]) {
  test(`the header keeps SOS on screen at ${width}px with the install button and the live-updates cue`, async ({ app, page }) => {
    await page.setViewportSize({ width, height: 768 });
    await signedInWithCrew(page, app, 'soshead');
    // No live socket, so the cue shows after its short delay.
    await page.routeWebSocket(/\/socket\.io\//, (ws) => ws.close());
    await page.goto(`${app.baseUrl}/crew`);
    await expect(page.getByTestId('sos-control')).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event('beforeinstallprompt')));
    const header = page.locator('#app > header');
    await expect(header.getByTestId('install-app-btn')).toBeVisible();
    await expect(header.getByRole('status').first()).toContainText('Live updates paused', { timeout: 15_000 });

    const nav = await boxOf(header.getByRole('navigation', { name: 'Main navigation' }));
    const bell = await boxOf(header.getByRole('link', { name: /^Inbox/ }));
    const dock = await boxOf(page.getByTestId('sos-control'));
    expect(nav.x + nav.width, 'the tabs run under the bell').toBeLessThanOrEqual(bell.x);
    expect(dock.x + dock.width).toBeLessThanOrEqual(width);
    expect((await boxOf(header)).height).toBeLessThanOrEqual(80);
    expect((await boxOf(header.getByTestId('install-app-btn'))).height, 'the install label wraps').toBeLessThanOrEqual(45);
    expect(await header.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  });
}
