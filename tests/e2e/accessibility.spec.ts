import { test, expect, createCrewViaApi, registerViaApi, signIn } from './fixtures.js';
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';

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
