import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import sharp from 'sharp';
import { renderInviteErrorPage, renderInviteJoinPage } from '../../lib/invite-pages.js';

// DP-14: the crew invite page and its error page on the brand shell. Rendered from the real
// renderers and loaded with setContent, so no database or server is needed. The /fonts files are
// not served here; the font checks read the computed family, and tests/design-css.test.ts covers
// that the files exist.

const joinArgs = {
  crewName: 'Example Crew',
  ownerName: 'Dana',
  memberCount: 6,
  spotsLeft: 2,
  festivalName: 'Example Fest',
  startDate: '2026-11-06',
  endDate: '2026-11-08',
  inviteCode: 'ABC123',
  origin: 'https://example.test',
  memberInitials: ['D', 'A', 'B', 'C', 'E'],
  now: new Date('2026-10-28T12:00:00Z'),
};
const join = renderInviteJoinPage(joinArgs);
const error = renderInviteErrorPage("We couldn't find a crew with this code.");

const rgbToLuminance = (rgb: string) => {
  const [r, g, b] = (rgb.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map((v) => {
    const c = Number(v) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

test('the longest username does not scroll the join page sideways at 200% text', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.setContent(renderInviteJoinPage({ ...joinArgs, ownerName: 'maximilian_featherstoneh' }));
  await page.addStyleTag({ content: 'html { font-size: 200%; }' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

for (const [name, crewName] of [['one word', 'M'.repeat(60)], ['many words', 'The Extremely Coordinated Sunrise Breakfast Burrito Alliance']] as const) {
  test(`a crew name of 60 characters in ${name} stays on its cloth at 320 px and 200% text`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.setContent(renderInviteJoinPage({ ...joinArgs, crewName }));
    await page.addStyleTag({ content: 'html { font-size: 200%; }' });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    // With the words hidden, every pixel where they stood must have the colour of the cloth: the flag leans and waves, so its box proves nothing.
    await page.addStyleTag({ content: '.ds-cloth > :not(.ds-flag) { visibility: hidden; }' });
    const { clip, cloth } = await page.locator('.ds-cloth').evaluate((el) => {
      const words = [...el.querySelectorAll('h1, p')].map((line) => line.getBoundingClientRect());
      const top = words[0]!.top + scrollY;
      return {
        clip: { x: words[0]!.left, y: top, width: words[0]!.width, height: words.at(-1)!.bottom + scrollY - top },
        cloth: getComputedStyle(el).getPropertyValue('--cloth').trim(),
      };
    });
    const { channels } = await sharp(await page.screenshot({ clip, fullPage: true })).stats();
    const colour = cloth.match(/[0-9a-f]{2}/gi)!.map((part) => parseInt(part, 16));
    expect(colour).toHaveLength(3);
    for (const [i, value] of colour.entries()) {
      expect(Math.abs(channels[i]!.min - value)).toBeLessThanOrEqual(3);
      expect(Math.abs(channels[i]!.max - value)).toBeLessThanOrEqual(3);
    }
  });
}

for (const scheme of ['dark', 'light'] as const) {
  for (const [label, width, height] of [['phone', 390, 844], ['desktop', 1440, 900]] as const) {
    for (const [page_, html] of [['join', join], ['error', error]] as const) {
      test(`invite ${page_} ${label} ${scheme}`, async ({ page }, testInfo) => {
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize({ width, height });
        await page.setContent(html);
        await testInfo.attach(`invite-${page_}-${label}-${scheme}`, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });

        const colours = await page.evaluate(() =>
          [...document.querySelectorAll('body, body *')].flatMap((el) => {
            const s = getComputedStyle(el);
            return [s.color, s.backgroundColor, s.borderTopColor];
          }),
        );
        expect(colours).not.toContain('rgb(214, 21, 79)'); // #d6154f
        expect(colours).not.toContain('rgb(255, 92, 133)'); // #ff5c85

        const family = await page.locator('h1').evaluate((el) => getComputedStyle(el).fontFamily);
        // WebKit and Firefox write the name without quotes.
        expect(family.split(',')[0]!.replace(/["']/g, '')).toBe('Clash Display');

        const { ink, fill } = await page.locator('main .ds-cta').first().evaluate((el) => {
          const s = getComputedStyle(el);
          return { ink: s.color, fill: s.backgroundColor };
        });
        const [a, b] = [rgbToLuminance(ink), rgbToLuminance(fill)].sort((x, y) => y - x) as [number, number];
        expect((a + 0.05) / (b + 0.05)).toBeGreaterThanOrEqual(4.5);

        if (page_ === 'join') {
          await expect(page.locator('.ds-face')).toHaveText(['D', 'A', '+4']);
          await expect(page.locator('.iv-crew p')).toContainText('Led by Dana, in 9 days');
        } else {
          await expect(page.locator('svg[aria-label="Festie"]')).toBeVisible();
        }

        const results = await new AxeBuilder({ page }).analyze();
        expect(results.violations.filter((v) => ['serious', 'critical'].includes(v.impact ?? ''))).toEqual([]);
      });
    }
  }
}
