import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { renderFestivalPage } from '../../lib/festival-page.js';

// DP-13: the public festival page on the brand shell. The page is rendered from the real
// renderer and loaded with setContent, so no database or server is needed. The /fonts files
// are not served here; the font checks read the computed family, and tests/design-css.test.ts
// covers that the files exist.

const FESTIVAL = {
  id: 'fest-1',
  name: 'Example Fest',
  location: 'Example Field',
  timeZone: 'America/New_York',
  stages: [
    { id: 'a', name: 'Main Stage', color: '#7c3aed' },
    { id: 'b', name: 'Garden', color: '#16a34a' },
  ],
  days: ['2026-11-06', '2026-11-07', '2026-11-08'].map((date, index) => ({
    label: `Day ${index + 1}`,
    date,
    sets: [
      { id: `s${index}a`, artist: `Opener ${index + 1}`, stageId: 'a', startTime: '20:00', endTime: '21:00' },
      { id: `s${index}b`, artist: `Closer ${index + 1}`, stageId: 'b', startTime: '23:00', endTime: '00:30' },
    ],
  })),
};

const html = renderFestivalPage({ festival: FESTIVAL, origin: 'https://example.test', slug: 'example-fest' });

const rgbToLuminance = (rgb: string) => {
  const [r, g, b] = (rgb.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map((v) => {
    const c = Number(v) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

test('long names do not scroll the page sideways at 320 px and 200% text', async ({ page }) => {
  const long = { ...FESTIVAL, name: 'M'.repeat(60), stages: FESTIVAL.stages.map((s) => ({ ...s, name: `${s.name} ${'x'.repeat(40)}` })) };
  await page.setViewportSize({ width: 320, height: 700 });
  await page.setContent(renderFestivalPage({ festival: long, origin: 'https://example.test', slug: 'example-fest' }));
  await page.addStyleTag({ content: 'html { font-size: 200%; }' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test.describe('with the text size of the browser at 200%', () => {
  test.use({ hasTouch: true, isMobile: true });
  test.skip(({ browserName }) => browserName !== 'chromium', 'only Chromium can set its own text size here');

  test('the pole stays clear of Open in app, and the times stand on one line at 320 px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    // The em rules of @media follow the browser's text size. A font-size on html does not reach them.
    await (await page.context().newCDPSession(page)).send('Page.setFontSizes', { fontSizes: { standard: 32 } });
    await page.setContent(html);
    const edges = await page.evaluate(() => ({
      pill: document.querySelector('.ds-open-app')!.getBoundingClientRect(),
      flag: document.querySelector('.ds-flag')!.getBoundingClientRect(),
      end: getComputedStyle(document.querySelector('.fp-set-time span')!).display,
      width: document.documentElement.scrollWidth,
    }));
    expect(edges.pill.height).toBeGreaterThan(0);
    expect(edges.flag.top).toBeGreaterThanOrEqual(edges.pill.bottom);
    expect(edges.end).toBe('inline');
    expect(edges.width).toBe(320);
  });
});

for (const scheme of ['dark', 'light'] as const) {
  for (const [label, width, height] of [['phone', 390, 844], ['desktop', 1440, 900]] as const) {
    test(`festival page ${label} ${scheme}`, async ({ page }, testInfo) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height });
      await page.setContent(html);
      await testInfo.attach(`festival-${label}-${scheme}`, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });

      const colours = await page.evaluate(() =>
        [...document.querySelectorAll('body, body *')].flatMap((el) => {
          const s = getComputedStyle(el);
          return [s.color, s.backgroundColor, s.borderTopColor];
        }),
      );
      expect(colours).not.toContain('rgb(214, 21, 79)');

      const family = await page.locator('h1').evaluate((el) => getComputedStyle(el).fontFamily);
      // WebKit and Firefox write the name without quotes.
      expect(family.split(',')[0]!.replace(/["']/g, '')).toBe('Clash Display');

      const { ink, fill } = await page.locator('main .ds-cta').first().evaluate((el) => {
        const s = getComputedStyle(el);
        return { ink: s.color, fill: s.backgroundColor };
      });
      const [a, b] = [rgbToLuminance(ink), rgbToLuminance(fill)].sort((x, y) => y - x) as [number, number];
      expect((a + 0.05) / (b + 0.05)).toBeGreaterThanOrEqual(4.5);

      const box = await page.locator('.fp-jump a').first().boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);

      if (width >= 900) {
        const columns = await page.locator('.fp-days').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
        expect(columns).toBeGreaterThanOrEqual(2);
      }
      await expect(page.locator('details')).toHaveCount(0);
      await expect(page.locator('.fp-set').first()).toBeVisible();

      const results = await new AxeBuilder({ page }).analyze();
      expect(results.violations.filter((v) => ['serious', 'critical'].includes(v.impact ?? ''))).toEqual([]);
    });
  }
}
