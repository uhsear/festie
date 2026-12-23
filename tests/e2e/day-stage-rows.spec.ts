import { test, expect } from './fixtures.js';
import type { Page } from '@playwright/test';

/**
 * Day and stage chip rows (SubHeader + ScrollRow) at phone to desktop widths.
 *
 * The fixture festival has 2 days and 2 stages, so each case rewrites the
 * fest-1 detail response to N days and M stages. Days that fit share the rail
 * evenly; days that do not fit scroll, with a fade and chevron on the hidden side.
 */

const WIDTHS = [320, 360, 390, 412, 673, 768, 1024, 1280];

async function withShape(page: Page, dayCount: number, stageCount: number, firstDay = '2026-06-05') {
  await page.route(/\/api\/v1\/festivals\/fest-1(\?.*)?$/, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    const fest = body.data ?? body;
    const [first] = fest.days;
    fest.days = Array.from({ length: dayCount }, (_, i) => ({
      ...first,
      id: `day-${i}`,
      dayIndex: i,
      label: '',
      date: new Date(Date.parse(`${firstDay}T12:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10),
      sets: i === 0 ? first.sets : [],
    }));
    const [stage] = fest.stages;
    fest.stages = Array.from({ length: stageCount }, (_, i) =>
      i < 2 ? fest.stages[i] ?? { ...stage, id: `stage-${i}` } : { ...stage, id: `stage-${i}`, name: `Kinetic Field Stage ${i + 1}` },
    );
    await route.fulfill({ response: res, json: body });
  });
}

/** Seeds the saved schedule prefs for the fixture festival before the app boots. */
async function withPrefs(page: Page, prefs: { hiddenDays?: number[]; activeStages?: string[] }) {
  await page.addInitScript((p) => {
    const byFestival = { 'fest-1': { view: null, activeStages: [], onlyMine: false, searchQuery: '', hiddenDays: [], dismissedPhase: null, groupBy: null, ...p } };
    localStorage.setItem('festie-schedule-prefs', JSON.stringify({ state: { byFestival }, version: 1 }));
  }, prefs);
}

/** True when the element sits fully inside its row's scroller. */
const insideTrack = (el: Element) => {
  const box = el.closest('.scroll-row-track')!.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  return r.left >= box.left - 1 && r.right <= box.right + 1;
};

async function chipBoxes(page: Page) {
  // Day chips only: the "+N hidden" chip sits outside the equal-width grid.
  const chips = page.getByRole('group', { name: 'Festival days' }).locator('.day-chip-grid > button');
  await expect(chips.first()).toBeVisible();
  return chips.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().width));
}

for (const width of WIDTHS) {
  test(`three days share the day rail evenly at ${width}px`, async ({ page, app }) => {
    await page.setViewportSize({ width, height: 800 });
    await withShape(page, 3, 2);
    await page.goto(`${app.baseUrl}/cards`);
    const widths = await chipBoxes(page);
    expect(widths).toHaveLength(3);
    for (const w of widths) expect(Math.abs(w - widths[0]!)).toBeLessThanOrEqual(1);
    const track = page.getByRole('group', { name: 'Festival days' });
    const overflow = await track.evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await expect(page.getByTestId('scroll-more-right')).toHaveCount(0);
    // No chip label is clipped.
    const clipped = await track.getByRole('button').evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth).length);
    expect(clipped).toBe(0);
    await page.screenshot({ path: test.info().outputPath(`web-${width}-3d-2s.png`) });
  });

  test(`ten days scroll with a cue that flips at the end at ${width}px`, async ({ page, app }) => {
    await page.setViewportSize({ width, height: 800 });
    await withShape(page, 10, 12);
    await page.goto(`${app.baseUrl}/cards`);
    const widths = await chipBoxes(page);
    for (const w of widths) expect(Math.abs(w - widths[0]!)).toBeLessThanOrEqual(1);
    const days = page.locator('.scroll-row').filter({ has: page.getByRole('group', { name: 'Festival days' }) });
    const track = page.getByRole('group', { name: 'Festival days' });
    // Ten days fit from lg, where the rail can take a line of its own.
    const overflows = width < 1024;
    await expect.poll(() => track.evaluate((el) => el.scrollWidth > el.clientWidth + 2)).toBe(overflows);
    if (overflows) {
      await expect(days).toHaveClass(/fade-right/);
      await expect(days).not.toHaveClass(/fade-left/);
      await expect(days.getByTestId('scroll-more-right')).toBeVisible();
    } else {
      await expect(days.getByTestId('scroll-more-right')).toHaveCount(0);
    }
    await page.screenshot({ path: test.info().outputPath(`web-${width}-10d-12s.png`) });

    // Twelve stages never fit: the stage row shows its own right cue, and no stage name is cut.
    if (width < 768) await page.getByRole('button', { name: 'Filters' }).click();
    const stageTrack = page.getByRole('group', { name: 'Filter by stage' });
    const stages = page.locator('.scroll-row').filter({ has: stageTrack });
    await expect(stages).toHaveClass(/fade-right/);
    await expect(stages.getByTestId('scroll-more-right')).toBeVisible();
    const cut = await stageTrack.getByRole('button').evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth).length);
    expect(cut).toBe(0);
    await page.screenshot({ path: test.info().outputPath(`web-${width}-10d-12s-stages.png`) });
    if (width < 768) await page.getByRole('button', { name: 'Filters' }).click();
    if (overflows) {
      // Scroll to the end: the cue moves to the left.
      await track.evaluate((el) => el.scrollTo({ left: el.scrollWidth, behavior: 'instant' }));
      await expect(days).toHaveClass(/fade-left/);
      await expect(days).not.toHaveClass(/fade-right/);
      await expect(days.getByTestId('scroll-more-left')).toBeVisible();
      await page.screenshot({ path: test.info().outputPath(`web-${width}-10d-12s-end.png`) });
    }
  });
}

test('the selected day starts in view when it is past the rail edge at 320px', async ({ page, app }) => {
  // Ten days end on Jun 6, fest-1's real last day: the picker still opens fest-1 as live, and selects
  // the last day as today on load, so no click scrolls it for us.
  await page.clock.setSystemTime(new Date('2026-06-06T20:00:00Z'));
  await page.setViewportSize({ width: 320, height: 800 });
  await withShape(page, 10, 2, '2026-05-28');
  await page.goto(`${app.baseUrl}/cards`);
  expect(await chipBoxes(page)).toHaveLength(10);
  const last = page.getByRole('group', { name: 'Festival days' }).locator('.day-chip-grid > button').last();
  await expect(last).toHaveText(/Jun 6/);
  await expect(last).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => last.evaluate(insideTrack)).toBe(true);
  await page.screenshot({ path: test.info().outputPath('web-320-10d-2s-last.png') });
});

test('a chosen stage past the row edge starts in view at 320px', async ({ page, app }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await withShape(page, 3, 12);
  await withPrefs(page, { activeStages: ['stage-11'] });
  await page.goto(`${app.baseUrl}/cards`);
  await chipBoxes(page);
  // An active filter keeps the fold open.
  const stageTrack = page.getByRole('group', { name: 'Filter by stage' });
  if (!(await stageTrack.isVisible())) await page.locator('[aria-controls="subheader-filters"]').click();
  const chosen = stageTrack.getByRole('button', { name: 'Kinetic Field Stage 12' });
  await expect(chosen).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => chosen.evaluate(insideTrack)).toBe(true);
});

test('three days still fit at 320px when another day is hidden', async ({ page, app }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await withShape(page, 4, 2);
  await withPrefs(page, { hiddenDays: [3] });
  await page.goto(`${app.baseUrl}/cards`);
  const widths = await chipBoxes(page);
  expect(widths).toHaveLength(3);
  const track = page.getByRole('group', { name: 'Festival days' });
  await expect(track.getByRole('button', { name: /hidden day/ })).toBeVisible();
  for (const chip of await track.locator('.day-chip-grid > button').all()) {
    expect(await chip.evaluate(insideTrack)).toBe(true);
  }
  await page.screenshot({ path: test.info().outputPath('web-320-4d-1hidden.png') });
});

test.describe('touch', () => {
  test.use({ hasTouch: true });

  test('a finger swipe scrolls the day rail at 320px', async ({ page, app, browserName }) => {
    test.skip(browserName !== 'chromium', 'synthesized touch scroll needs the Chrome DevTools Protocol');
    await page.setViewportSize({ width: 320, height: 800 });
    await withShape(page, 10, 2);
    await page.goto(`${app.baseUrl}/cards`);
    await chipBoxes(page);
    const track = page.getByRole('group', { name: 'Festival days' });
    const box = (await track.boundingBox())!;
    const selected = await track.locator('[aria-pressed="true"]').textContent();
    // A real finger drag from right to left, as raw touch events through the browser's input pipeline.
    const cdp = await page.context().newCDPSession(page);
    const y = Math.round(box.y + box.height / 2);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y }] });
    let x = Math.round(box.x + box.width - 40);
    await touch('touchStart', x);
    for (let i = 0; i < 10; i++) await touch('touchMove', (x -= 20));
    await touch('touchEnd');
    await expect.poll(() => track.evaluate((el) => el.scrollLeft)).toBeGreaterThan(50);
    // Scrolling is not selecting: the chosen day stays put.
    await expect(track.locator('[aria-pressed="true"]')).toHaveText(selected!);
  });
});

test('one day and two stages show no scroll cue at 320px', async ({ page, app }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await withShape(page, 1, 2);
  await page.goto(`${app.baseUrl}/cards`);
  await chipBoxes(page);
  await expect(page.getByTestId('scroll-more-right')).toHaveCount(0);
  await expect(page.getByTestId('scroll-more-left')).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('web-320-1d-2s.png') });
});
