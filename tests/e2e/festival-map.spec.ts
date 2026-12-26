/** The festival map as one page: the shared map, its header, its one dock and the guide, with a crew, an SOS and no signal. */
import type { BrowserContext, Page } from '@playwright/test';
import pg from 'pg';

import { test, expect, FIXTURE_NOW, createCrewViaApi, registerViaApi, signIn } from './fixtures.js';

type App = { baseUrl: string; planner: { io: unknown } };
type Emit = (event: string, payload: object) => void;

const MAIN = { lat: 41.8805, lng: -87.6205 };
const FOREST = { lat: 41.8795, lng: -87.6195 };
const HOUR = 3_600_000;

/** The street tiles come from another host, so the tests answer for it: here there is no signal to it. */
async function withoutStreets(context: BrowserContext) {
  await context.route('https://tiles.openfreemap.org/**', (route) => route.abort('internetdisconnected'));
}

const dock = (page: Page) => page.getByRole('region', { name: 'Find on the map' });
const mapBox = (page: Page) => page.getByRole('region', { name: /map with/i });
const mark = (page: Page, name: RegExp) => mapBox(page).getByRole('button', { name });

async function openMap(page: Page, app: App) {
  await page.goto(`${app.baseUrl}/map`);
  await expect(mark(page, /^Main Stage/)).toBeVisible();
  await expect(dock(page)).toBeVisible();
}

/** A signed-in person with a crew, and the way to send what the server sends to that crew. */
async function crewOnMap(page: Page, app: App, prefix: string) {
  await withoutStreets(page.context());
  const username = `${prefix}_${Date.now()}`;
  await registerViaApi(page.context(), app, username);
  const { id } = await createCrewViaApi(page.context(), app, `${prefix} crew ${Date.now()}`);
  await signIn(page, app, username);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openMap(page, app);
  const io = app.planner.io as { to: (room: string) => { emit: Emit } };
  const emit: Emit = (event, payload) => io.to(`crew:${id}`).emit(event, { crewId: id, ...payload });
  return { id, emit };
}

/** The browser runs on the clock of the fixture, so the times of a position count from there. */
const now = (page: Page) => page.evaluate(() => Date.now());
const peerAt = (n: number, at: typeof MAIN, nowMs: number) => ({
  userId: `friend-${n}`,
  username: `Friend ${n}`,
  lat: at.lat + (n % 5) * 0.00001,
  lng: at.lng + (n % 7) * 0.00001,
  accuracy: 8,
  capturedAt: new Date(nowMs).toISOString(),
  serverAt: new Date(nowMs).toISOString(),
  expiresAt: new Date(nowMs + HOUR).toISOString(),
});

for (const [width, height] of [[320, 568], [390, 844], [844, 390], [1280, 800], [1600, 900]] as const) {
  test(`the map fills the page at ${width} by ${height}, and nothing scrolls`, async ({ app, page }) => {
    await page.setViewportSize({ width, height });
    await withoutStreets(page.context());
    await openMap(page, app);
    const map = (await mapBox(page).boundingBox())!;
    const area = (await page.locator('#main-content').boundingBox())!;
    expect(Math.round(map.y + map.height)).toBe(Math.round(area.y + area.height));
    expect(map.width).toBe(Math.min(area.width, 1232));
    const bar = (await dock(page).boundingBox())!;
    expect(bar.x).toBeGreaterThanOrEqual(map.x);
    expect(bar.y).toBeGreaterThanOrEqual(map.y);
    expect(bar.x + bar.width).toBeLessThanOrEqual(map.x + map.width);
    expect(bar.y + bar.height).toBeLessThanOrEqual(map.y + map.height);
    const scroll = await page.evaluate(() => {
      const main = document.getElementById('main-content')!;
      const doc = document.documentElement;
      return [main.scrollHeight - main.clientHeight, main.scrollWidth - main.clientWidth, doc.scrollWidth - doc.clientWidth];
    });
    expect(scroll).toEqual([0, 0, 0]);
  });
}

test('thirty friends: the dock counts them, the crew lists them, and whoever stops is gone at once', async ({ app, page }) => {
  const { emit } = await crewOnMap(page, app, 'friends');
  const nowMs = await now(page);
  const send = () => {
    for (let n = 1; n <= 30; n++) emit('location:peer-update', peerAt(n, n <= 12 ? MAIN : FOREST, nowMs));
  };
  await expect(async () => {
    send();
    await expect(dock(page).getByRole('button', { name: /30 live/ })).toBeVisible({ timeout: 1000 });
  }).toPass();

  // Nobody is missing on the map: each friend is in one group or stands alone.
  const names = async () => {
    const labels = await mapBox(page).getByRole('button', { name: /Friend \d/ }).evaluateAll((marks) => marks.map((m) => m.getAttribute('aria-label')));
    return new Set(labels.join(' ').match(/Friend \d+/g)).size;
  };
  await expect.poll(names).toBe(30);

  await dock(page).getByRole('button', { name: /30 live/ }).click();
  const rows = dock(page).getByRole('button', { name: /Friend \d+/ });
  await expect(rows).toHaveCount(30);
  await rows.first().click();
  await expect(dock(page).getByRole('heading', { name: /^Friend \d+$/ })).toBeFocused();
  await page.keyboard.press('Escape');

  emit('location:peer-stopped', { userId: 'friend-3', reason: 'user' });
  await expect(dock(page).getByRole('button', { name: /29 live/ })).toBeVisible();
  await expect.poll(names).toBe(29);
});

test('your own share starts from the crew tile, shows over the map, and stops there', async ({ app, page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.context().grantPermissions(['geolocation']);
  await page.context().setGeolocation({ latitude: MAIN.lat, longitude: MAIN.lng, accuracy: 8 });
  await crewOnMap(page, app, 'share');
  // The page stands in June and the server does not, so the server would call every new share over.
  const real = Date.now;
  const shift = (await now(page)) - real();
  Date.now = () => real() + shift;
  try {
    await share(page);
  } finally {
    Date.now = real;
  }
});

async function share(page: Page) {
  await dock(page).getByRole('button', { name: /^Crew/ }).click();
  await dock(page).getByRole('button', { name: 'Share my live location' }).click();
  await expect(page).toHaveURL(/\/crew\?.*tab=find/);
  await page.getByRole('switch', { name: 'Share my live location with this crew' }).click();
  await page.getByRole('button', { name: 'Choose how long' }).click();
  await page.getByTestId('live-share-chooser').getByRole('button', { name: /1 hour/ }).click();
  await expect(page.getByText("You're sharing your live location")).toBeVisible();

  await page.getByRole('link', { name: 'Map', exact: true }).filter({ visible: true }).click();
  await expect(page.locator('#main-content').getByText(/^Sharing your spot/).first()).toBeVisible();
  await dock(page).getByRole('button', { name: /^Crew/ }).click();
  await dock(page).getByRole('button', { name: /^Stop/ }).click();
  await expect(page.locator('#main-content').getByText(/^Sharing your spot/)).toHaveCount(0);
  await expect(dock(page).getByRole('button', { name: 'Share my live location' })).toBeVisible();
}

test('an SOS comes first, says who sent it and when, stays clear of the SOS button and goes when it is over', async ({ app, page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { emit } = await crewOnMap(page, app, 'sos');
  // The person looks at another part of the map when the call comes.
  for (let drags = 0; drags < 3; drags++) {
    await page.mouse.move(360, 300);
    await page.mouse.down();
    await page.mouse.move(20, 300, { steps: 6 });
    await page.mouse.up();
  }
  await expect(mark(page, /^Forest Stage/)).not.toBeInViewport();
  const raisedAt = new Date(await now(page)).toISOString();
  await expect(async () => {
    emit('sos:raised', { userId: 'maya', username: 'Maya', raisedAt, position: { ...FOREST, capturedAt: raisedAt } });
    await expect(dock(page).getByText('SOS from your crew')).toBeVisible({ timeout: 1000 });
  }).toPass();
  await expect(mark(page, /^SOS from Maya/)).toBeInViewport();

  // The banner over every page opens the call on this map, and a second tap opens it again.
  for (let taps = 0; taps < 2; taps++) {
    await page.getByTestId('sos-banner').getByRole('button').click();
    await expect(dock(page).getByRole('heading', { name: 'Maya' })).toBeVisible();
    await expect(page).toHaveURL(/\/map$/);
    await dock(page).getByRole('button', { name: 'Close' }).click();
    await expect(dock(page).getByRole('heading', { name: 'Maya' })).toHaveCount(0);
  }

  await dock(page).getByRole('button', { name: /Maya/ }).click();
  await expect(dock(page).getByRole('heading', { name: 'Maya' })).toBeFocused();
  await expect(dock(page).getByText('Sent an SOS just now')).toBeVisible();
  await expect(dock(page).getByText('by Forest Stage')).toBeVisible();
  await expect(dock(page).getByRole('button', { name: /^Looking for you/ })).toBeEnabled();
  const card = (await dock(page).boundingBox())!;
  const button = (await page.getByTestId('sos-control').boundingBox())!;
  expect(card.y + card.height).toBeLessThanOrEqual(button.y + button.height);
  expect(card.x + card.width <= button.x || card.y + card.height <= button.y, 'the dock covers the SOS button').toBe(true);

  emit('sos:cleared', { userId: 'maya' });
  await expect(dock(page).getByText('SOS from your crew')).toHaveCount(0);
  await expect(dock(page).getByRole('heading', { name: 'Maya' })).toHaveCount(0);
  await expect(mark(page, /^SOS from/)).toHaveCount(0);
});

test('a meeting point starts with a tap on the map, and is on the map once it is saved', async ({ app, page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await crewOnMap(page, app, 'meet');
  await dock(page).getByRole('button', { name: /^Crew/ }).click();
  await dock(page).getByRole('button', { name: 'Add meeting point' }).click();
  await expect(dock(page).getByText('Tap the map where you want to meet')).toBeVisible();

  const addresses: string[] = [];
  page.on('framenavigated', (frame) => addresses.push(frame.url()));
  const box = (await mapBox(page).boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + 200);
  await expect(page).toHaveURL(/\/crew\?.*tab=find/);
  await page.getByRole('textbox', { name: 'Name' }).fill('Tall flag');
  // The spot can be where the person stands, so it is never in an address, and the history forgets it.
  expect(addresses.length).toBeGreaterThan(0);
  expect(addresses.join(' ')).not.toMatch(/mpL|41\.8|87\.6/);
  expect(await page.evaluate(() => JSON.stringify(history.state))).not.toContain('mpL');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'New meeting point' })).toHaveCount(0);
  await expect(page.getByText('Tall flag').first()).toBeVisible();

  await page.getByRole('link', { name: /Map/ }).first().click();
  await expect(mark(page, /Tall flag/)).toBeVisible();
});

test('the keyboard opens a stage and Escape gives the focus back to its mark', async ({ app, page }) => {
  await withoutStreets(page.context());
  await openMap(page, app);
  const stage = mark(page, /^Main Stage/);
  await stage.focus();
  await page.keyboard.press('Enter');
  await expect(dock(page).getByRole('heading', { name: 'Main Stage' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(stage).toBeFocused();
});

test('"Guide me" takes the place of the dock, and End brings the dock back with the focus', async ({ app, page }) => {
  await page.context().grantPermissions(['geolocation']);
  await page.context().setGeolocation({ latitude: 41.8801, longitude: -87.62, accuracy: 8 });
  await withoutStreets(page.context());
  await openMap(page, app);
  await mark(page, /^Forest Stage/).click();
  await dock(page).getByRole('button', { name: 'Guide me' }).click();
  await expect(dock(page)).toHaveCount(0);
  const guide = page.getByTestId('guide-dock');
  await expect(guide.getByRole('region', { name: 'Guiding you to Forest Stage' }).getByRole('heading')).toBeFocused();
  // Also when the tap comes while the map still moves to the card.
  await expect.poll(async () => {
    const [stage, panel] = [(await mark(page, /^Forest Stage/).boundingBox())!, (await guide.boundingBox())!];
    return stage.y + stage.height <= panel.y || stage.x >= panel.x + panel.width;
  }, 'the place stands clear of the guide').toBe(true);
  await guide.getByRole('button', { name: 'End' }).click();
  await expect(dock(page)).toBeVisible();
  await expect(guide).toHaveCount(0);
  await expect(dock(page).locator(':focus')).toHaveCount(1);
});

test('the map never asks for the position when it opens', async ({ app, page }) => {
  await page.addInitScript(() => {
    const state = window as unknown as { asked: number };
    state.asked = 0;
    for (const name of ['getCurrentPosition', 'watchPosition'] as const) {
      navigator.geolocation[name] = () => {
        state.asked += 1;
        return 1;
      };
    }
  });
  await withoutStreets(page.context());
  await openMap(page, app);
  const asked = () => page.evaluate(() => (window as unknown as { asked: number }).asked);
  expect(await asked()).toBe(0);
  await page.getByRole('button', { name: 'Where am I?' }).click();
  await expect.poll(asked).toBeGreaterThan(0);
});

for (const [width, height, text] of [[320, 700, 16], [390, 700, 16], [568, 320, 16], [390, 844, 32]] as const) {
  test(`without streets the marks stay, and one line says why, clear of the button beside it at ${width} by ${height} with ${text}px text`, async ({ app, page }) => {
    await page.addInitScript((px) => document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = `${px}px`; }), text);
    await page.setViewportSize({ width, height });
    await withoutStreets(page.context());
    await openMap(page, app);
    const note = page.getByTestId('festival-map').locator('[aria-hidden="true"]', { hasText: 'Streets need signal' });
    await expect(note).toBeVisible();
    await expect(mark(page, /^Forest Stage/)).toBeVisible();
    const button = (await page.getByRole('button', { name: 'Where am I?' }).boundingBox())!;
    await expect.poll(async () => {
      const box = (await note.boundingBox())!;
      return box.y + box.height <= button.y || box.x + box.width <= button.x;
    }).toBe(true);
  });
}

test('with text at 200 % on the smallest phone the page scrolls to the whole dock', async ({ app, page }) => {
  await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = '32px'; }));
  await page.setViewportSize({ width: 320, height: 568 });
  await withoutStreets(page.context());
  await page.goto(`${app.baseUrl}/map`);
  const tile = dock(page).getByRole('button', { name: /^Crew/ });
  await tile.scrollIntoViewIfNeeded();
  await expect(tile).toBeInViewport({ ratio: 1 });
  await tile.click();
  const sideways = await page.locator('#main-content').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(sideways).toBe(0);
});

for (const [width, height] of [[320, 568], [390, 844]] as const) {
  test(`with text at 200 % the wheel over the card of an SOS scrolls to its button at ${width} by ${height}`, async ({ app, page }) => {
    await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = '32px'; }));
    await page.setViewportSize({ width, height });
    const { emit } = await crewOnMap(page, app, 'large');
    const raisedAt = new Date(await now(page)).toISOString();
    await expect(async () => {
      emit('sos:raised', { userId: 'maya', username: 'Maya', message: 'Lost my group', raisedAt, position: { ...FOREST, capturedAt: raisedAt } });
      await expect(page.getByTestId('sos-banner')).toBeVisible({ timeout: 1000 });
    }).toPass();
    await page.getByTestId('sos-banner').getByRole('button').click();
    const title = dock(page).getByRole('heading', { name: 'Maya' });
    await expect(title).toBeFocused();
    const main = dock(page).getByRole('button', { name: 'Turn on location' });
    await expect(main).not.toBeInViewport({ ratio: 1 });
    // Like a finger: only what lies under the pointer may scroll. scrollIntoView would also pass in a box that no hand can move.
    const card = (await dock(page).boundingBox())!;
    const bar = (await page.getByTestId('sos-control').boundingBox())!;
    await page.mouse.move(card.x + 60, Math.min(card.y + 80, bar.y - 20));
    await expect(async () => {
      await page.mouse.wheel(0, 120);
      await expect(main).toBeInViewport({ ratio: 1, timeout: 300 });
    }).toPass({ timeout: 10_000 });
  });
}

for (const [width, text] of [[320, 16], [390, 32], [320, 32]] as const) {
  test(`the way to an SOS on the Crew page keeps "SOS" and the distance in its bar at ${width} wide with ${text}px text, and says when it ended`, async ({ app, page }) => {
    await page.addInitScript((px) => document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = `${px}px`; }), text);
    await page.setViewportSize({ width, height: 844 });
    await page.context().grantPermissions(['geolocation']);
    await page.context().setGeolocation({ latitude: MAIN.lat, longitude: MAIN.lng, accuracy: 8 });
    const { emit } = await crewOnMap(page, app, 'waybar');
    await page.goto(`${app.baseUrl}/crew?tab=find`);
    await page.getByRole('tablist', { name: 'Meeting points view' }).getByRole('tab', { name: 'Map' }).click();
    const raisedAt = new Date(await now(page)).toISOString();
    const position = { ...FOREST, accuracy: 8, capturedAt: new Date(Date.parse(raisedAt) - 2 * HOUR).toISOString() };
    const stop = page.getByRole('button', { name: 'Stop showing the way' });
    await expect(async () => {
      emit('sos:raised', { userId: 'maya', username: 'Maximiliana Constantinopel', message: 'Lost my group', raisedAt, position });
      await expect(stop).toBeVisible({ timeout: 1000 });
    }).toPass();
    const bar = stop.locator('xpath=..');
    const allow = bar.getByRole('button', { name: /^Turn on location/ });
    if (await allow.isVisible()) await allow.click();
    await expect(bar).toContainText(/about \d/);
    await expect(bar).toContainText('Last known spot, 2 h old');
    expect(await bar.evaluate((el) => el.scrollWidth - el.clientWidth), 'the bar scrolls sideways').toBe(0);
    const box = (await bar.boundingBox())!;
    for (const part of [bar.getByText('SOS', { exact: true }), bar.getByText(/about \d/)]) {
      const b = (await part.boundingBox())!;
      expect(b.x).toBeGreaterThanOrEqual(box.x);
      expect(b.x + b.width).toBeLessThanOrEqual(box.x + box.width);
    }
    // With normal text "close" stands beside the name, so the bar has room for the message.
    if (text === 16) expect((await stop.boundingBox())!.x).toBeGreaterThan(box.x + box.width / 2);
    emit('sos:cleared', { userId: 'maya' });
    // The toast and its copy for screen readers.
    await expect(page.getByText('SOS ended').first()).toBeVisible();
    await expect(stop).toHaveCount(0);
  });
}

for (const [width, height] of [[390, 844], [1280, 800]] as const) {
  test(`a tap on the SOS banner opens the call on the festival map, and the banner shrinks beside it at ${width} wide`, async ({ app, page }) => {
    await page.setViewportSize({ width, height });
    const { emit } = await crewOnMap(page, app, 'sosmap');
    const raisedAt = new Date(await now(page)).toISOString();
    const banner = page.getByTestId('sos-banner').getByRole('button');
    await expect(async () => {
      emit('sos:raised', { userId: 'maya', username: 'Maya', message: 'Lost my group', raisedAt, position: { ...FOREST, accuracy: 8, capturedAt: raisedAt } });
      await expect(banner).toBeVisible({ timeout: 1000 });
    }).toPass();
    // The first card, or the pill when the test was slow.
    await banner.press('Enter');
    await expect(page).toHaveURL(/\/map/);
    await expect(dock(page)).toContainText('Lost my group');
    const pill = (await banner.boundingBox())!;
    expect(pill.width).toBeLessThan(300);
    const map = (await mapBox(page).boundingBox())!;
    expect(pill.y + pill.height, 'the pill lies over the map').toBeLessThanOrEqual(map.y);
  });
}

for (const [width, text] of [[320, 16], [390, 32], [320, 32]] as const) {
  test(`the way to a friend with a long name fits its bar at ${width} wide with ${text}px text, also after a push`, async ({ app, page }) => {
    await page.addInitScript((px) => document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = `${px}px`; }), text);
    await page.setViewportSize({ width, height: 844 });
    await page.context().grantPermissions(['geolocation']);
    await page.context().setGeolocation({ latitude: MAIN.lat, longitude: MAIN.lng, accuracy: 8 });
    const { emit } = await crewOnMap(page, app, 'longname');
    await page.goto(`${app.baseUrl}/crew?tab=find`);
    await page.getByRole('tablist', { name: 'Meeting points view' }).getByRole('tab', { name: 'Map' }).click();
    const at = await now(page);
    // A user name has no spaces, so nothing in it breaks by itself.
    const name = 'maximiliana_constantinopel_iii';
    const friend = page.getByRole('button', { name: new RegExp(`^${name}, `) });
    await expect(async () => {
      emit('location:peer-update', { ...peerAt(1, FOREST, at), username: name });
      await expect(friend).toBeVisible({ timeout: 1000 });
    }).toPass();
    await friend.press('Enter');
    const bar = page.getByRole('button', { name: 'Stop showing the way' }).locator('xpath=..');
    const sideways = () => bar.evaluate((el) => el.scrollWidth - el.clientWidth);
    await expect(bar).toContainText(`Sends ${name} a push`);
    expect(await sideways(), 'the bar scrolls sideways before the location is on').toBe(0);
    await bar.getByRole('button', { name: /^Turn on location/ }).click();
    await expect(bar).toContainText(/· (about )?\d/);
    expect(await sideways(), 'the bar scrolls sideways on the way').toBe(0);
    await bar.getByRole('button', { name: /looking for them/ }).click();
    await expect(bar.locator('p[aria-live]')).toBeVisible();
    expect(await sideways(), 'the bar scrolls sideways after the push').toBe(0);
  });
}

for (const [width, height, text] of [[320, 568, 16], [390, 844, 16], [390, 844, 32], [320, 568, 32]] as const) {
  test(`the locate button covers neither the list button nor the open mark at ${width} by ${height} with ${text}px text`, async ({ app, page }) => {
    await page.addInitScript((px) => document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = `${px}px`; }), text);
    await page.setViewportSize({ width, height });
    await page.context().grantPermissions(['geolocation']);
    await page.context().setGeolocation({ latitude: MAIN.lat, longitude: MAIN.lng, accuracy: 8 });
    await withoutStreets(page.context());
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openMap(page, app);
    const map = page.getByTestId('festival-map');
    const locate = map.getByRole('button', { name: 'Show my location' });
    const list = map.locator('header').getByRole('button');
    const clear = async (other: typeof locate) => {
      // With an open card it may be away.
      if (!(await locate.isVisible())) return true;
      const [a, b] = [(await locate.boundingBox())!, (await other.boundingBox())!];
      return a.x >= b.x + b.width || a.x + a.width <= b.x || a.y >= b.y + b.height || a.y + a.height <= b.y;
    };
    // At rest there is always room for it.
    await expect(locate).toBeVisible();
    await expect.poll(() => clear(list)).toBe(true);
    await mark(page, /^Forest Stage/).focus();
    await page.keyboard.press('Enter');
    await expect(dock(page).getByRole('heading', { name: 'Forest Stage' })).toBeFocused();
    await expect.poll(() => clear(list)).toBe(true);
    await expect.poll(() => clear(mark(page, /^Forest Stage/))).toBe(true);
  });
}

/**
 * The smallest PMTiles archive (version 3) with one vector tile for the whole world: a square of water. It is written
 * out here, so the test needs no map file.
 */
function worldOfWater(): number[] {
  const zigzag = (n: number) => (n << 1) ^ (n >> 31);
  const varint = (n: number): number[] => (n > 127 ? [(n & 127) | 128, ...varint(n >>> 7)] : [n]);
  const field = (id: number, bytes: number[]) => [...varint((id << 3) | 2), ...varint(bytes.length), ...bytes];
  const text = (s: string) => [...Buffer.from(s)];
  const square = [9, 0, 0, 26, 4096, 0, 0, 4096, -4096, 0].flatMap((n, i) => varint([0, 3].includes(i) ? n : zigzag(n)));
  const feature = [...varint(3 << 3), 3, ...field(4, [...square, 15])];
  const tile = field(3, [...varint(15 << 3), 2, ...field(1, text('water')), ...field(2, feature), ...varint(5 << 3), ...varint(4096)]);
  const directory = [1, 0, 1, ...varint(tile.length), 1];
  const meta = text('{"vector_layers":[{"id":"water","fields":{}}]}');
  const head = Buffer.alloc(127);
  head.write('PMTiles', 0, 'latin1');
  head[7] = 3;
  const metaAt = 127 + directory.length;
  const tileAt = metaAt + meta.length;
  [127, directory.length, metaAt, meta.length, tileAt, 0, tileAt, tile.length, 1, 1, 1].forEach((n, i) => head.writeBigUInt64LE(BigInt(n), 8 + i * 8));
  // Clustered, no compression in the directory or the tile, vector tiles, zoom 0 to 0.
  head.set([1, 1, 1, 1, 0, 0], 96);
  [-1_800_000_000, -850_000_000, 1_800_000_000, 850_000_000].forEach((n, i) => head.writeInt32LE(n, 102 + i * 4));
  // The reader always asks for the first 16 KB, and the service worker refuses a range past the end of the file.
  return [...head, ...directory, ...meta, ...tile, ...new Array<number>(16_384).fill(0)];
}

test.describe('no signal', () => {
  // These need the app's service worker, which the other specs block.
  test('a saved map opens with its ground and its marks', async ({ app, browser }) => {
    const archive = 'https://tiles.example.test/fest.pmtiles';
    // The festival has a map to download, and this device has it.
    const pool = new pg.Pool({ connectionString: app.databaseUrl });
    try {
      await pool.query("UPDATE festivals SET map_config = map_config || $1::jsonb WHERE id = 'fest-1'", [
        JSON.stringify({ offlineBasemap: { pmtilesUrl: archive } }),
      ]);
    } finally {
      await pool.end();
    }
    // A real archive is on the app's own https host. This server speaks http, so its policy would refuse the one above.
    const context = await browser.newContext({ serviceWorkers: 'allow', reducedMotion: 'reduce', bypassCSP: true });
    try {
      await context.clock.setSystemTime(FIXTURE_NOW);
      await context.addInitScript(() => localStorage.setItem('festie_onboarding_completed', 'true'));
      const page = await context.newPage();
      // The server can still hold the festival from before.
      await expect
        .poll(async () => (await context.request.get(`${app.baseUrl}/api/v1/festivals/fest-1`)).text(), { timeout: 45_000 })
        .toContain(archive);
      await page.goto(`${app.baseUrl}/map`);
      await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => !!navigator.serviceWorker.controller));
      await page.evaluate(
        async ([url, bytes]) => {
          const cache = await caches.open('offline-map-cache');
          await cache.put(url as string, new Response(new Uint8Array(bytes as number[]), { headers: { 'content-type': 'application/octet-stream' } }));
        },
        [archive, worldOfWater()] as const,
      );
      await expect(mark(page, /^Main Stage/)).toBeVisible();

      await context.setOffline(true);
      await page.reload();
      await expect(mark(page, /^Main Stage/)).toBeVisible();
      await expect(dock(page)).toBeVisible();
      await expect(page.getByText('Streets need signal')).toHaveCount(0);
      // One worker reads the map: Safari gives only the first one the saved files.
      expect(page.workers().length).toBeLessThanOrEqual(1);
    } finally {
      await context.close();
    }
  });
});
