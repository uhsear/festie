import { test, expect, createCrewViaApi, registerViaApi, signIn } from './fixtures.js';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';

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

test.describe('accessibility (axe) — open dialog', () => {
  test('no serious/critical a11y violations in the Create Crew dialog', async ({ app, page }) => {
    await registerViaApi(page.context(), app, `a11ydialog_${Date.now()}`);
    await page.goto(`${app.baseUrl}/crew`);
    await page.getByRole('button', { name: 'Create Crew' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expectNoGatingViolations(page, 'the Create Crew dialog');
  });
});
