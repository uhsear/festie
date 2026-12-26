import { test, expect, FIXTURE_NOW, createCrewViaApi, openUserContext, registerViaApi, signIn } from './fixtures.js';
import AxeBuilder from '@axe-core/playwright';
import type { Browser, BrowserContext, Locator, Page } from '@playwright/test';

/**
 * Automated accessibility scan (axe-core) over the key guest-reachable routes,
 * then over the signed-in surfaces: crew tabs, account, inbox, wrap and the set
 * detail panel.
 *
 * Runs the real WCAG rule engine against the in-process, Postgres-seeded app
 * from ./fixtures (same harness as festival-planner.spec). This is the
 * "prevention-side detector" complement to the author-time `jsx-a11y` eslint
 * rules: eslint catches static JSX defects, axe catches rendered-DOM defects
 * (roles, names, contrast, landmarks) the linter can't see.
 *
 * Gate policy: fail on `serious` + `critical` violations (the impactful,
 * unambiguous ones); `minor`/`moderate` are logged for visibility but do not
 * fail the run yet. Ratchet the gate down (include moderate) once the routes
 * are clean — see the filter below.
 */

// Guest-renderable routes (no auth needed): fest-1 auto-loads on '/', the auth
// screens render standalone, and /picks renders the GuestTeaser in place.
const ROUTES = ['/', '/login', '/register', '/picks'] as const;

const GATE_IMPACTS = new Set(['serious', 'critical']);

async function waitForShell(page: Page) {
  // '/' mounts #app; /login and /register mount .auth-screen. Wait for whichever
  // this route renders, then let async content settle before scanning.
  await page.locator('#app, .auth-screen').first().waitFor({ state: 'visible' });
  await page.waitForLoadState('networkidle');
}

// /account mounts the sections below the first screen only when they near the viewport. Scroll each one that is
// still unmounted into view, so axe audits every section as it did before they were lazy. A mount can grow the page
// and push the next one further away, so look again after each.
const LAZY_PLACEHOLDER = '[aria-hidden="true"][style*="min-height"]';
async function mountLazySections(page: Page) {
  const placeholders = page.locator(LAZY_PLACEHOLDER);
  await expect(async () => {
    if (await placeholders.count()) await placeholders.first().scrollIntoViewIfNeeded({ timeout: 1_000 });
    expect(await placeholders.count()).toBe(0);
  }).toPass({ timeout: 20_000 });
  await page.locator('#main-content').evaluate((el) => el.scrollTo(0, 0));
}

// Scan the page as rendered right now and fail on serious/critical violations.
// `baseline` lists known, documented defects on this page: a rule id plus a pattern that the failing
// node's HTML must match. Matching nodes are still logged but do not fail the run; the rule stays
// active for every other node. Every entry needs a reason at its call site and leaves the list
// when the defect is fixed.
type BaselineEntry = { rule: string; nodeHtml: RegExp };

async function expectNoGatingViolations(page: Page, label: string, baseline: readonly BaselineEntry[] = []) {
  // Axe reads the colour a node has at that instant. After mount the app can switch theme (Match system) and
  // transition colours. Reduced motion shortens fades but keeps colour transitions on, so also wait for finite animations and
  // transitions to end. Looping animations (skeleton shimmer) never end and finished fill-forwards ones linger, so skip both.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForFunction(
    () =>
      document
        .getAnimations()
        .every((a) => a.playState === 'finished' || a.effect?.getComputedTiming().iterations === Infinity),
    undefined,
    { timeout: 10_000 },
  );
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();

  // Surface everything axe found for this route (helps triage the tail).
  if (results.violations.length) {
    const summary = results.violations.map((v) => ({
      id: v.id,
      impact: v.impact,
      nodes: v.nodes.map((n) => ({ target: n.target, html: n.html })),
      help: v.helpUrl,
    }));
    // eslint-disable-next-line no-console
    console.log(`axe violations on ${label}:
${JSON.stringify(summary, null, 2)}`);
  }

  const gating = results.violations
    .filter((v) => GATE_IMPACTS.has(v.impact ?? ''))
    .map((v) => ({
      ...v,
      nodes: v.nodes.filter((n) => !baseline.some((b) => b.rule === v.id && b.nodeHtml.test(n.html))),
    }))
    .filter((v) => v.nodes.length > 0);
  expect(gating, `serious/critical a11y violations on ${label}`).toEqual([]);
}

test.describe('accessibility (axe) — key routes', () => {
  for (const route of ROUTES) {
    test(`no serious/critical a11y violations on ${route}`, async ({ app, page }) => {
      await page.goto(`${app.baseUrl}${route}`);
      await waitForShell(page);
      await expectNoGatingViolations(page, route);
    });
  }
});

// The reader's own colours do not reach an SVG fill by themselves, so the name kept the fills of the Festie theme.
test('with forced colours the name and the pictures take the text colour of the reader', async ({ app, page, browserName }) => {
  test.skip(browserName === 'webkit', 'WebKit has no forced colours');
  await page.emulateMedia({ forcedColors: 'active', colorScheme: 'dark' });
  for (const [route, drawing] of [
    ['/login', '[data-testid="brand-wordmark"] path'],
    ['/no-such-page', '.empty-state-illustration path.fill-text-primary'],
  ] as const) {
    await page.goto(`${app.baseUrl}${route}`);
    await waitForShell(page);
    await expect(page.locator(drawing).first()).toBeAttached();
    const { fills, text } = await page.evaluate((selector) => {
      const probe = document.body.appendChild(document.createElement('i'));
      probe.style.color = 'CanvasText';
      const text = getComputedStyle(probe).color;
      probe.remove();
      return { text, fills: [...new Set([...document.querySelectorAll(selector)].map((path) => getComputedStyle(path).fill))] };
    }, drawing);
    expect(fills, route).toEqual([text]);
  }
});

/** Three companies, a stand-in for the button that Google draws itself, and an invite of a crew with long names. */
async function mockSignInParts(page: Page) {
  const json = (data: object) => ({ json: { data, error: null } });
  await page.route('**/auth/providers', (r) =>
    r.fulfill(json({ google: { webClientId: 'x' }, apple: { servicesId: 'x', redirectUri: 'https://example.com' }, discord: { clientId: 'x' } })),
  );
  await page.route('**/auth/oauth/nonce', (r) => r.fulfill(json({ nonce: 'nonce-1234567890abcdef' })));
  await page.route('**/crews/join-preview/**', (r) =>
    r.fulfill(
      json({
        crewName: 'The Extraordinarily Long Supercalifragilistic Night Owls Of Orlando',
        ownerName: 'averyveryverylongusername12345',
        memberCount: 4,
        maxMembers: 10,
        spotsLeft: 6,
        festivalId: 'fest-1',
        festivalName: 'The Neon Garden Pavilion Festival of Lights and Sound',
        startDate: '2026-06-05',
        endDate: '2026-06-07',
        expiresAt: null,
      }),
    ),
  );
  await page.route('https://appleid.cdn-apple.com/**', (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.route('https://accounts.google.com/gsi/client', (r) =>
    r.fulfill({
      contentType: 'text/javascript',
      body: `window.google = { accounts: { id: { initialize() {}, renderButton(el, { width }) {
        const button = document.createElement('div');
        button.textContent = 'Continue with Google';
        button.dataset.testid = 'google-stand-in';
        button.style.cssText = 'box-sizing:border-box;height:40px;border:1px solid;border-radius:20px;display:grid;place-items:center;width:' + width + 'px';
        el.replaceChildren(button);
      } } } };`,
    }),
  );
}

test.describe('accessibility (text size) — pages before the app', () => {
  // The server allows Google's script only when Google sign-in is set up, and here it is not.
  test.use({ bypassCSP: true });

  test.beforeEach(async ({ page }) => {
    await mockSignInParts(page);
  });

  for (const route of ['/login', '/register', '/login?joinCrew=ABC123', '/forgot-password', '/reset-password', `/reset-password?token=${'a'.repeat(64)}`]) {
    test(`at 320 px and 140 % text nothing is cut on ${route.split('?token')[0]}${route.includes('token') ? ' with a token' : ''}`, async ({ app, page }) => {
      await page.setViewportSize({ width: 320, height: 700 });
      await page.goto(`${app.baseUrl}${route}`);
      await waitForShell(page);
      await page.evaluate(() => (document.documentElement.style.fontSize = '140%'));
      if (route.includes('joinCrew')) await expect(page.getByText(/^The Extraordinarily Long/)).toBeVisible();
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      const cut = () =>
        page.evaluate(() =>
          [...document.querySelectorAll<HTMLElement>('.auth-screen :is(a, button, h1, h2, p, label, li)')]
            .filter((el) => {
              const box = el.getBoundingClientRect();
              if (box.width <= 1 || el.closest('.sr-only')) return false;
              return box.left < -1 || box.right > innerWidth + 1 || (getComputedStyle(el).display !== 'inline' && el.scrollWidth > el.clientWidth + 1);
            })
            .map((el) => el.textContent),
        );
      await expect.poll(cut).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    });
  }

  for (const [width, button] of [[390, 358], [1280, 400]] as const) {
    test(`the three company buttons are equally wide at ${width} px`, async ({ app, page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${app.baseUrl}/login`);
      await waitForShell(page);
      await page.mouse.move(5, 5);
      const google = page.getByTestId('google-stand-in');
      await expect(google).toBeVisible();
      const boxes = await Promise.all(
        [google, page.getByRole('button', { name: 'Continue with Apple' }), page.getByRole('button', { name: 'Continue with Discord' })].map((b) => b.boundingBox()),
      );
      expect(boxes.map((b) => Math.round(b!.width))).toEqual([button, button, button]);
      expect(new Set(boxes.map((b) => Math.round(b!.x))).size).toBe(1);
    });
  }

  for (const width of [1024, 1440]) {
    test(`the form stands in the right half at ${width} px, beside the sample acts`, async ({ app, page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${app.baseUrl}/login`);
      await waitForShell(page);
      await expect(page.getByTestId('auth-lineup-panel')).toBeVisible();
      const form = (await page.locator('.auth-screen form').first().boundingBox())!;
      expect(form.x).toBeGreaterThanOrEqual(width / 2);
      expect(Math.abs(form.x + form.width / 2 - width * 0.75)).toBeLessThanOrEqual(8);
    });
  }

  for (const width of [390, 1024, 1440]) {
    test(`the name keeps clear of the offline line at ${width} px`, async ({ app, page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${app.baseUrl}/login`);
      await waitForShell(page);
      await page.context().setOffline(true);
      const line = page.getByRole('status').filter({ hasText: 'Offline' });
      await expect(line).toBeVisible();
      const gap = async () => {
        const [name, bar] = [await page.getByTestId('brand-wordmark').boundingBox(), await line.boundingBox()];
        return name!.y - (bar!.y + bar!.height);
      };
      // The drawing is 28 px in a target of 44, so 8 of the space belong to the target.
      await expect.poll(gap).toBeGreaterThanOrEqual(15);
    });
  }
});

// Signed-in surfaces. The user owns a crew so the crew tabs render their real content, not the empty state.
const SIGNED_IN_ROUTES = [
  '/crew?tab=find',
  '/crew?tab=members',
  '/crew?tab=plan',
  '/crew?tab=money',
  '/account',
  '/inbox',
  '/wrap',
] as const;

test.describe('accessibility (axe) — signed-in routes', () => {
  test.beforeEach(async ({ app, page }) => {
    const username = `a11y_${Date.now()}`;
    await registerViaApi(page.context(), app, username);
    await createCrewViaApi(page.context(), app, `A11y Crew ${Date.now()}`);
    await signIn(page, app, username);
  });

  for (const route of SIGNED_IN_ROUTES) {
    test(`no serious/critical a11y violations on ${route}`, async ({ app, page }) => {
      await page.goto(`${app.baseUrl}${route}`);
      await waitForShell(page);
      if (route === '/account') await mountLazySections(page);
      await expectNoGatingViolations(page, route);
    });
  }

  test('no serious/critical a11y violations in the set detail panel', async ({ page }) => {
    const card = page.locator('[data-testid="set-card"][data-artist="Alpha"]');
    await expect(card).toBeVisible();
    await card.getByRole('button', { name: /^Alpha — / }).click();
    await expect(page.locator('[aria-label="Set detail panel"]')).toBeVisible();
    await page.waitForLoadState('networkidle');
    // Baseline: the related-set buttons ("Gamma", "Beta") use an aria-label that starts with the
    // artist but does not contain the visible text as one phrase (WCAG 2.5.3 label in name).
    // Only nodes with that aria-label ending are ignored. Fix in
    // packages/web/src/components/features/AlsoPlaysSection.tsx, then drop this entry.
    await expectNoGatingViolations(page, 'the set detail panel', [
      { rule: 'label-content-name-mismatch', nodeHtml: /aria-label="[^"]*Open this set\./ },
    ]);
  });
});

type SeedApp = { baseUrl: string; databaseUrl: string };

async function post(context: BrowserContext, app: SeedApp, path: string, data: unknown = {}) {
  const res = await context.request.post(`${app.baseUrl}/api/v1${path}`, {
    headers: { 'content-type': 'application/json', 'x-festie-request': '1' },
    data,
  });
  expect(res.ok(), `POST ${path} failed (${res.status()})`).toBe(true);
  return ((await res.json()) as { data: { poll: { id: string } } }).data;
}

/**
 * The signed-in owner of a crew, with one more member. The owner's poll has all its votes on the first option, and the
 * member offers a ride. Both leave a line in the activity list.
 */
async function openCrewWithMember(page: Page, browser: Browser, app: SeedApp) {
  const stamp = Date.now();
  const owner = `state_${stamp}`;
  await registerViaApi(page.context(), app, owner);
  const crew = await createCrewViaApi(page.context(), app, `State Crew ${stamp}`);
  const { poll } = await post(page.context(), app, `/crews/${crew.id}/polls`, {
    question: 'When do we leave?',
    options: ['Yes, leave together at nine', 'No, stay'],
  });
  await post(page.context(), app, `/crews/${crew.id}/polls/${poll.id}/vote`, { optionIndexes: [0] });
  const other = await openUserContext(browser);
  await registerViaApi(other, app, `mate_${stamp}`);
  await post(other, app, '/crews/join', { inviteCode: crew.inviteCode });
  await post(other, app, `/crews/${crew.id}/rides`, { driver: 'Bo', seats: 3 });
  await signIn(page, app, owner);
  return { crewId: crew.id, other };
}

/** What a person cannot see in the page as it stands: a switch without its knob, a choice without its mark, words under a bar. */
async function unseenStates(page: Page) {
  return page.evaluate(() => {
    type Rgba = [number, number, number, number];
    const rgba = (value: string): Rgba => {
      const [r = 0, g = 0, b = 0, a = 1] = (value.match(/[\d.]+/g) ?? []).map(Number);
      return [r, g, b, a];
    };
    const light = (c: Rgba) => {
      const [r, g, b] = c.slice(0, 3).map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const contrast = (a: Rgba, b: Rgba) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);
    const ground = (el: Element | null): Rgba => {
      for (let node = el; node; node = node.parentElement) {
        const fill = rgba(getComputedStyle(node).backgroundColor);
        if (fill[3] > 0.99) return fill;
      }
      return rgba(getComputedStyle(document.body).backgroundColor);
    };
    const shown = (el: Element) => el.getClientRects().length > 0 && getComputedStyle(el).visibility === 'visible';
    const name = (el: Element) => `${el.getAttribute('role') ?? el.tagName} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40)}"`;
    const faults: string[] = [];
    let switches = 0;
    let chosen = 0;
    let bars = 0;

    for (const el of [...document.querySelectorAll<HTMLButtonElement>('[role="switch"]')].filter(shown)) {
      switches += 1;
      const natural = el.disabled;
      for (const disabled of [false, true]) {
        el.disabled = disabled;
        const ratio = contrast(ground(el.firstElementChild), ground(el));
        if (ratio < 3) faults.push(`${name(el)} (${el.ariaChecked}, disabled ${disabled}): knob ${ratio.toFixed(2)}`);
      }
      el.disabled = natural;
    }

    const marks = '[aria-pressed="true"], [aria-selected="true"], [role="radio"][aria-checked="true"], [aria-current="page"]';
    for (const el of [...document.querySelectorAll(marks)].filter(shown)) {
      chosen += 1;
      const style = getComputedStyle(el);
      if (contrast(ground(el), ground(el.parentElement)) < 3 && parseFloat(style.borderBottomWidth) < 3) faults.push(`${name(el)}: no mark`);
      if (contrast(rgba(style.color), ground(el)) < 4.5) faults.push(`${name(el)}: words too faint`);
      const words = document.createRange();
      words.selectNodeContents(el);
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const lines: DOMRect[] = [];
      while (walker.nextNode()) {
        if (walker.currentNode.parentElement!.closest('.sr-only')) continue;
        words.selectNode(walker.currentNode);
        lines.push(...words.getClientRects());
      }
      for (const empty of [...el.querySelectorAll(':empty')].filter(shown)) {
        if (empty.closest('svg') || rgba(getComputedStyle(empty).backgroundColor)[3] === 0) continue;
        const box = empty.getBoundingClientRect();
        if (lines.some((line) => box.left < line.right - 1 && line.left < box.right - 1 && box.top < line.bottom - 1 && line.top < box.bottom - 1)) {
          faults.push(`${name(el)}: words under a filled box`);
        }
      }
    }

    for (const el of [...document.querySelectorAll('.crew-poll-bar')].filter((bar) => bar.getBoundingClientRect().width > 0)) {
      bars += 1;
      const ratio = contrast(ground(el), ground(el.parentElement));
      if (ratio < 3) faults.push(`result bar in ${name(el.closest('button') ?? el)}: ${ratio.toFixed(2)}`);
    }
    return { faults, switches, chosen, bars };
  });
}

test.describe('forced colours', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'only Chromium draws every control in the forced colours here');

  for (const colorScheme of ['dark', 'light'] as const) {
    test(`every switch, choice, tab and result bar shows its state, ${colorScheme}`, async ({ app, page, browser }) => {
      await openCrewWithMember(page, browser, app);
      await page.emulateMedia({ forcedColors: 'active', colorScheme, reducedMotion: 'reduce' });
      const seen = { switches: 0, chosen: 0, bars: 0 };
      for (const route of ['/cards', '/picks', '/crew?tab=find', '/crew?tab=members', '/crew?tab=plan', '/crew?tab=money', '/account']) {
        await page.goto(`${app.baseUrl}${route}`);
        await waitForShell(page);
        if (route === '/account') await mountLazySections(page);
        if (route === '/crew?tab=plan') await expect(page.getByRole('button', { name: /^Yes, leave together/ })).toBeVisible();
        const { faults, ...counts } = await unseenStates(page);
        expect(faults, `states a person cannot see on ${route}`).toEqual([]);
        for (const key of ['switches', 'chosen', 'bars'] as const) seen[key] += counts[key];
      }
      expect(seen.switches).toBeGreaterThan(5);
      expect(seen.chosen).toBeGreaterThan(10);
      expect(seen.bars).toBeGreaterThan(0);
    });
  }
});

test.describe('poll results', () => {
  for (const colorScheme of ['dark', 'light'] as const) {
    test(`the words on the option you voted for reach 4.5:1, ${colorScheme}`, async ({ app, page, browser }) => {
      await openCrewWithMember(page, browser, app);
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.goto(`${app.baseUrl}/crew?tab=plan`);
      const mine = page.getByRole('button', { name: /^Yes, leave together at nine, 100 percent/ });
      await expect(mine).toHaveAttribute('aria-pressed', 'true');
      const results = await new AxeBuilder({ page }).include('[aria-pressed="true"]').withRules(['color-contrast']).analyze();
      expect(results.violations).toEqual([]);
      expect(results.incomplete).toEqual([]);
    });
  }
});

test.describe('focus after a button that goes away or waits', () => {
  test('Show more in the activity list moves to the first new row', async ({ app, page, browser }) => {
    const { crewId } = await openCrewWithMember(page, browser, app);
    for (const driver of ['Al', 'Cy', 'Di', 'Ed', 'Flo']) {
      await post(page.context(), app, `/crews/${crewId}/rides`, { driver, seats: 2 });
    }
    await page.goto(`${app.baseUrl}/crew?tab=find`);
    const rows = page.getByRole('list', { name: 'Crew activity' }).getByRole('listitem');
    await expect(rows).toHaveCount(5);
    await page.getByRole('button', { name: /^Show \d+ more$/ }).press('Enter');
    await expect(rows.nth(5)).toBeFocused();
  });

  test('a sent poll reminder takes the focus and says so once', async ({ app, page, browser }) => {
    await openCrewWithMember(page, browser, app);
    await page.goto(`${app.baseUrl}/crew?tab=plan`);
    await page.getByRole('button', { name: 'Remind 1 person' }).press('Enter');
    await expect(page.getByText('Reminder sent', { exact: true })).toBeFocused();
    // No second message, for example a toast, says it again.
    await expect(page.getByText(/Reminder sent/)).toHaveCount(1);
  });

  test('taking and leaving a seat keeps the focus on the seat button', async ({ app, page, browser }) => {
    await openCrewWithMember(page, browser, app);
    await page.goto(`${app.baseUrl}/crew?tab=plan`);
    await page.getByRole('button', { name: 'Take a seat: Bo' }).press('Enter');
    const leave = page.getByRole('button', { name: 'Leave ride: Bo' });
    await expect(leave).toBeFocused();
    // The words change a moment before the save ends, and a busy button takes no press.
    await expect(leave).not.toHaveAttribute('aria-busy');
    await leave.press('Enter');
    await expect(page.getByRole('button', { name: 'Take a seat: Bo' })).toBeFocused();
  });

  test('a Packed save that ends while the person types leaves the words and the packed item alone', async ({ app, page }) => {
    const username = `pack_${Date.now()}`;
    await registerViaApi(page.context(), app, username);
    const crew = await createCrewViaApi(page.context(), app, `Pack Crew ${Date.now()}`);
    await post(page.context(), app, `/crews/${crew.id}/packing`, { label: 'Tent', claimed: true });
    await signIn(page, app, username);
    const saves: unknown[] = [];
    let endSave = () => {};
    const held = new Promise<void>((resolve) => { endSave = resolve; });
    await page.route('**/packing/*', async (r) => {
      saves.push(r.request().postDataJSON());
      await held;
      await r.fallback();
    });
    await page.goto(`${app.baseUrl}/crew?tab=plan`);
    const packed = page.getByRole('button', { name: 'Packed: Tent' });
    await packed.press('Enter');
    await expect(packed).toHaveAttribute('aria-busy', 'true');
    await expect(packed).toBeFocused();
    await page.getByRole('button', { name: 'Add packing item' }).click();
    const box = page.getByRole('textbox', { name: 'Item' });
    await expect(box).toBeFocused();
    await page.keyboard.type('Big blue');
    endSave();
    await expect(packed).not.toHaveAttribute('aria-busy');
    await page.keyboard.type(' tarp for rain', { delay: 30 });
    await expect(box).toHaveValue('Big blue tarp for rain');
    await expect(packed).toHaveAttribute('aria-pressed', 'true');
    expect(saves).toEqual([{ packed: true }]);
  });

  test('"I\'m OK" gives its focus to the title of the check-in card', async ({ app, page }) => {
    const username = `ok_${Date.now()}`;
    await registerViaApi(page.context(), app, username);
    const crew = await createCrewViaApi(page.context(), app, `Timer Crew ${Date.now()}`);
    await post(page.context(), app, `/crews/${crew.id}/checkin`, { minutes: 30 });
    // The server runs on today's clock and the page on the fixture's, so the page reads its own end time.
    const dueAt = new Date(FIXTURE_NOW.getTime() + 30 * 60_000).toISOString();
    await page.route(/\/checkin$/, (r) => r.fulfill({ json: { data: { checkin: { dueAt, minutes: 30 } }, error: null } }));
    await signIn(page, app, username);
    await page.goto(`${app.baseUrl}/crew?tab=find`);
    await page.getByRole('button', { name: "I'm OK. Stop the check-in timer." }).press('Enter');
    await expect(page.getByText('Check-in timer', { exact: true })).toBeFocused();
  });

  test('Download on Picks keeps the focus for a person without picks', async ({ app, page }) => {
    const username = `dl_${Date.now()}`;
    await registerViaApi(page.context(), app, username);
    await signIn(page, app, username);
    await page.goto(`${app.baseUrl}/picks`);
    const card = page.getByRole('region', { name: 'Download festival for offline' });
    const download = card.getByRole('button').first();
    await expect(download).toHaveText('Download');
    await expect(page.getByRole('heading', { name: 'No picks yet' })).toBeVisible();
    await download.press('Enter');
    await expect(card.getByRole('status')).toHaveText(/^Offline download (complete|failed)$/);
    await expect(download).toBeFocused();
  });

  for (const [route, name] of [
    ['/manage', 'Resend email'],
    ['/crew', /^(Send|Resend) link$/],
    ['/account', /^(Send|Resend) link to confirm your email$/],
  ] as const) {
    test(`the email button on ${route} keeps the focus while it waits, and sends once`, async ({ app, page }) => {
      const username = `mail_${Date.now()}`;
      await registerViaApi(page.context(), app, username);
      await signIn(page, app, username);
      let sends = 0;
      await page.route('**/api/v1/auth/resend-verification', (r) => {
        sends += 1;
        return r.fulfill({ json: { data: { ok: true }, error: null } });
      });
      // The confirm-email notice of /crew comes only together with a page, and for sure with the second one.
      await page.goto(`${app.baseUrl}${route === '/crew' ? '/picks' : route}`);
      if (route === '/crew') {
        await page.getByRole('link', { name: 'Crew', exact: true }).first().click();
        // The new page takes the focus when it opens, so the button is pressed after that.
        await expect(page.locator('#main-content:focus, #main-content h1:focus')).toHaveCount(1);
      }
      const button = page.locator('#main-content, [data-testid="verify-email-banner"]').getByRole('button', { name }).last();
      await button.press('Enter');
      await expect(button).toHaveAttribute('aria-disabled', 'true');
      await expect(button).not.toHaveAttribute('aria-busy');
      await expect(button).toBeFocused();
      await button.press('Enter');
      expect(sends).toBe(1);
      // A screen reader reads each change of the focused button, so its words must not count the seconds.
      const said = await button.evaluate(async (el) => {
        const words = new Set([el.getAttribute('title')]);
        const watch = new MutationObserver(() => words.add(el.getAttribute('title')));
        watch.observe(el, { attributeFilter: ['title'] });
        await new Promise((resolve) => setTimeout(resolve, 2500));
        return [...words];
      });
      expect(said).toEqual(['Available again within 30 seconds']);
    });
  }
});

for (const [width, fontSize] of [[380, '100%'], [390, '100%'], [390, '150%'], [390, '175%'], [390, '200%'], [320, '175%'], [320, '200%']] as const) {
  test(`the offline row of Picks keeps its words clear of Download at ${width}px and ${fontSize} text`, async ({ app, page }) => {
    const username = `offrow_${Date.now()}`;
    await registerViaApi(page.context(), app, username);
    await signIn(page, app, username);
    await page.setViewportSize({ width, height: 844 });
    await page.goto(`${app.baseUrl}/picks`);
    await page.addStyleTag({ content: `html { font-size: ${fontSize}; }` });
    const card = page.getByRole('region', { name: 'Download festival for offline' });
    const checkRow = async (title: string) => {
      const words = card.getByText(title);
      await expect(words).toBeVisible();
      const { text, buttons, row } = await words.evaluate((el) => {
        const range = document.createRange();
        const box = ({ left, right, top, bottom }: DOMRect) => ({ left, right, top, bottom });
        const section = el.closest('section')!;
        const buttons = [...section.querySelectorAll('button')].map((b) => {
          range.selectNodeContents(b);
          return { ...box(b.getBoundingClientRect()), inside: box(range.getBoundingClientRect()) };
        });
        range.selectNodeContents(el);
        return { text: [...range.getClientRects()].map(box), buttons, row: box(section.getBoundingClientRect()) };
      });
      for (const b of buttons) {
        expect(b.left).toBeGreaterThanOrEqual(row.left);
        expect(b.right).toBeLessThanOrEqual(row.right);
        expect(b.inside.left).toBeGreaterThanOrEqual(b.left);
        expect(b.inside.right).toBeLessThanOrEqual(b.right);
        for (const t of text) {
          const apart = t.right <= b.left || b.right <= t.left || t.bottom <= b.top || b.bottom <= t.top;
          expect(apart, `words ${JSON.stringify(t)} under a button ${JSON.stringify(b)}`).toBe(true);
        }
      }
      return row;
    };
    const row = await checkRow('Not saved for offline');
    if (fontSize === '100%') expect(row.bottom - row.top).toBeLessThanOrEqual(56);
    const off = await card.getByRole('button', { name: 'Show offline download details' }).evaluate((b) => {
      const outer = b.getBoundingClientRect();
      const inner = b.querySelector('svg')!.getBoundingClientRect();
      return { x: inner.left + inner.right - outer.left - outer.right, y: inner.top + inner.bottom - outer.top - outer.bottom };
    });
    // Twice the distance between the two middles.
    expect(Math.abs(off.x)).toBeLessThanOrEqual(2);
    expect(Math.abs(off.y)).toBeLessThanOrEqual(2);
    // The download waits for its first answer, so the row can be measured with the longer word and the spinner.
    await page.route('**/api/**', () => {});
    await card.getByRole('button', { name: 'Download', exact: true }).click();
    await expect(card.getByRole('button', { name: 'Downloading…' })).toBeVisible();
    await checkRow('Downloading for offline…');
  });
}

test('accessibility (axe) — the letters of a face are not the visible label of its button', async ({ app, page }) => {
  // Two names give two letters. Axe skips a single one, so the accounts above never showed this.
  const [username, password] = ['Jane Doe', 'Str0ngTest!Pw7'];
  const made = await page.context().request.post(`${app.baseUrl}/api/v1/auth/register`, {
    headers: { 'content-type': 'application/json', 'x-festie-request': '1' },
    data: { username, password, confirmPassword: password, dateOfBirth: '1995-01-01', tosAccepted: true, email: 'jane.doe@example.com' },
  });
  expect(made.ok(), await made.text()).toBe(true);
  await signIn(page, app, username, password);
  const face = page.getByRole('button', { name: 'Open user menu' }).getByRole('img', { name: username });
  expect(await face.evaluate((el) => getComputedStyle(el, '::before').content)).toContain('JD');
  await expectNoGatingViolations(page, 'a page with a two-letter face');
});

test.describe('accessibility (axe) — open dialog', () => {
  test('no serious/critical a11y violations in the Create Crew dialog', async ({ app, page }) => {
    await registerViaApi(page.context(), app, `a11ydialog_${Date.now()}`);
    await page.goto(`${app.baseUrl}/crew`);
    await page.getByRole('button', { name: 'Create Crew' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expectNoGatingViolations(page, 'the Create Crew dialog');
  });
});

/** What a reader cannot read: a word cut in two, or one that comes closer than `air` px to the sides of its control. */
async function badWords(root: Locator, air = 0) {
  return root.evaluate((el, room) => {
    const bad: string[] = [];
    const range = document.createRange();
    const nodes = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (nodes.nextNode()) {
      const node = nodes.currentNode as Text;
      const holder = node.parentElement!;
      if (holder.closest('.sr-only') || !holder.getClientRects().length) continue;
      const box = (holder.closest('button, a, [role="tab"]') ?? el).getBoundingClientRect();
      for (const word of node.data.matchAll(/[^\s-]+/g)) {
        range.setStart(node, word.index);
        range.setEnd(node, word.index + word[0].length);
        const at = range.getBoundingClientRect();
        if (at.width <= 1) continue;
        if (new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1) bad.push(`${word[0]} is cut in two`);
        const left = Math.floor(Math.min(at.left - box.left, box.right - at.right));
        if (left < room) bad.push(`${word[0]} has ${left} px beside it`);
      }
    }
    return bad;
  }, air);
}

test.describe('accessibility (text size) — signed-in parts at 200 % text', () => {
  // The two ways a reader gets large text: a larger root size, and a larger browser font, which also moves the rem breakpoints.
  const WAYS = ['page', 'browser'] as const;

  async function openAs(page: Page, app: { baseUrl: string }, username: string) {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await registerViaApi(page.context(), app, username);
    await createCrewViaApi(page.context(), app, 'Night Owls');
  }

  async function enlarge(page: Page, way: (typeof WAYS)[number]) {
    if (way === 'page') await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    else await (await page.context().newCDPSession(page)).send('Page.setFontSizes', { fontSizes: { standard: 32 } });
  }

  for (const way of WAYS) {
    test.describe(`with a larger ${way} font`, () => {
      test.skip(({ browserName }) => way === 'browser' && browserName !== 'chromium', 'Only Chromium lets a test set the browser font.');

      test('the crew tabs keep every word inside its own tab', async ({ app, page }) => {
        const username = `tabs_${Date.now()}`;
        await openAs(page, app, username);
        await signIn(page, app, username);
        await page.goto(`${app.baseUrl}/crew?tab=members`);
        const tabs = page.getByRole('tablist', { name: 'Crew tabs' });
        await expect(tabs).toBeVisible();
        await enlarge(page, way);
        for (const width of [320, 360, 390, 430, 600, 767, 768, 900, 1023, 1024, 1100, 1280]) {
          await page.setViewportSize({ width, height: 844 });
          await expect.poll(() => badWords(tabs, 4), `at ${width} px`).toEqual([]);
        }
      });

      test('the kinds of meeting point keep air beside their words at 390 px', async ({ app, page }) => {
        const username = `kinds_${Date.now()}`;
        await openAs(page, app, username);
        await signIn(page, app, username);
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto(`${app.baseUrl}/crew?tab=find`);
        await page.getByRole('button', { name: /meeting point/i }).first().click();
        const kinds = page.getByRole('group', { name: 'Meeting point type' });
        await expect(kinds).toBeVisible();
        await enlarge(page, way);
        await expect.poll(() => badWords(kinds, 8)).toEqual([]);
      });

      test('the status choices keep air beside their words at 390 px', async ({ app, page }) => {
        const username = `status_${Date.now()}`;
        await openAs(page, app, username);
        await signIn(page, app, username);
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto(`${app.baseUrl}/crew?tab=find`);
        await page.getByRole('button', { name: 'Share status' }).click();
        const choices = page.getByRole('group', { name: 'Status presets' });
        await expect(choices).toBeVisible();
        await enlarge(page, way);
        await expect.poll(() => badWords(choices, 8)).toEqual([]);
      });

      test('the clash heading is whole at 320 px', async ({ app, page }) => {
        const username = `clash_${Date.now()}`;
        await openAs(page, app, username);
        const headers = { 'content-type': 'application/json', 'x-festie-request': '1' };
        const joined = await page.context().request.post(`${app.baseUrl}/api/v1/profiles`, { headers, data: { festivalId: 'fest-1' } });
        const { data } = (await joined.json()) as { data: { id: string } };
        const saved = await page.context().request.put(`${app.baseUrl}/api/v1/profiles/${data.id}`, {
          headers,
          data: { picks: { 'set-a': 'must', 'set-b': 'maybe' } },
        });
        expect(saved.ok(), await saved.text()).toBe(true);
        await signIn(page, app, username);
        await page.setViewportSize({ width: 320, height: 700 });
        await page.goto(`${app.baseUrl}/picks`);
        const clashes = page.getByRole('region', { name: 'Schedule clashes' });
        await expect(clashes).toBeVisible();
        await enlarge(page, way);
        // The heading with the overlap and the walk, not the rows under it.
        const head = clashes.getByRole('heading', { name: /^Schedule clash/ }).locator('xpath=..');
        await expect(head).toContainText('min walk');
        await expect.poll(() => badWords(head)).toEqual([]);
      });

      test('the account menu cuts no word at 320 px', async ({ app, page }) => {
        // A name of ten letters, longer than the room beside the face.
        await openAs(page, app, 'Montgomery');
        await signIn(page, app, 'Montgomery');
        await page.setViewportSize({ width: 320, height: 700 });
        await page.getByTestId('profile-badge').click();
        const menu = page.getByRole('dialog', { name: 'User menu' });
        await expect(menu).toBeVisible();
        await enlarge(page, way);
        await expect.poll(() => badWords(menu)).toEqual([]);
        // With room for it, the name has its full size again.
        await page.setViewportSize({ width: 1280, height: 900 });
        await expect(menu.getByText('Montgomery', { exact: true })).toHaveCSS('font-size', '40px');
        await expect.poll(() => badWords(menu)).toEqual([]);
      });
    });
  }

  test('with normal text the status choices keep two columns and whole lines', async ({ app, page }) => {
    const username = `columns_${Date.now()}`;
    await openAs(page, app, username);
    await signIn(page, app, username);
    await page.goto(`${app.baseUrl}/crew?tab=find`);
    await page.getByRole('button', { name: 'Share status' }).click();
    const choices = page.getByRole('group', { name: 'Status presets' });
    await expect(choices).toBeVisible();
    for (const width of [390, 600, 768, 1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const columns = () => choices.evaluate((el) => new Set([...el.children].map((c) => Math.round(c.getBoundingClientRect().left))).size);
      await expect.poll(columns, `at ${width} px`).toBe(2);
    }
    // At 1280 px every label stood on one line.
    await page.setViewportSize({ width: 1280, height: 900 });
    const lines = () => choices.evaluate((el) => [...el.querySelectorAll('button > span')].filter((s) => {
      const range = document.createRange();
      range.selectNodeContents(s);
      return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1;
    }).map((s) => s.textContent));
    await expect.poll(lines).toEqual([]);
  });
});
