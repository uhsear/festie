import { test, expect } from './fixtures.js';
import type { Page } from '@playwright/test';

/**
 * Day and stage chip rows (SubHeader + ScrollRow) at phone to desktop widths.
 *
 * The fixture festival has 2 days and 2 stages, so each case rewrites the
 * fest-1 detail response to N days and M stages. Days that fit share the rail
 * evenly; days that do not fit scroll, with a fade and chevron on the hidden side.
 */

const WIDTHS = [320, 360, 390, 412, 768, 1280];

async function withShape(page: Page, dayCount: number, stageCount: number) {
  await page.route(/\/api\/v1\/festivals\/fest-1(\?.*)?$/, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    const fest = body.data ?? body;
    const [first] = fest.days;
    fest.days = Array.from({ length: dayCount }, (_, i) => ({
      ...first,
      dayIndex: i,
      label: '',
      date: `2026-06-${String(5 + i).padStart(2, '0')}`,
      sets: i === 0 ? first.sets : [],
    }));
    const [stage] = fest.stages;
    fest.stages = Array.from({ length: stageCount }, (_, i) =>
      i < 2 ? fest.stages[i] ?? { ...stage, id: `stage-${i}` } : { ...stage, id: `stage-${i}`, name: `Kinetic Field Stage ${i + 1}` },
    );
    await route.fulfill({ response: res, json: body });
  });
}

async function chipBoxes(page: Page) {
  const chips = page.getByRole('group', { name: 'Festival days' }).getByRole('button');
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
    const overflows = await track.evaluate((el) => el.scrollWidth > el.clientWidth + 2);
    if (overflows) {
      await expect(days).toHaveClass(/fade-right/);
      await expect(days).not.toHaveClass(/fade-left/);
      await expect(days.getByTestId('scroll-more-right')).toBeVisible();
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
      // Select the last day: the rail scrolls it into view and the cue moves to the left.
      await track.evaluate((el) => el.scrollTo({ left: el.scrollWidth, behavior: 'instant' }));
      await expect(days).toHaveClass(/fade-left/);
      await expect(days).not.toHaveClass(/fade-right/);
      await expect(days.getByTestId('scroll-more-left')).toBeVisible();
      await page.screenshot({ path: test.info().outputPath(`web-${width}-10d-12s-end.png`) });
    }
  });
}

test('five days at 320px scroll and keep the chosen day in view', async ({ page, app }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await withShape(page, 5, 2);
  await page.goto(`${app.baseUrl}/cards`);
  await chipBoxes(page);
  const track = page.getByRole('group', { name: 'Festival days' });
  const last = track.getByRole('button').last();
  await last.click();
  await expect(last).toHaveAttribute('aria-pressed', 'true');
  await expect
    .poll(() =>
      last.evaluate((el) => {
        const box = el.parentElement!.parentElement!.getBoundingClientRect();
        const r = el.getBoundingClientRect();
        return r.left >= box.left - 1 && r.right <= box.right + 1;
      }),
    )
    .toBe(true);
  await page.screenshot({ path: test.info().outputPath('web-320-5d-2s-last.png') });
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
