import { test, expect, type Page } from '@playwright/test';

// DP-72: the header wordmark has one rendered height at every breakpoint.
const BASE_URL = process.env.BASE_URL || 'http://localhost:4000';

test('header wordmark has one height at 380, 480 and 1440 px', async ({ page }) => {
  const heights: number[] = [];
  for (const width of [380, 480, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(new URL('/', BASE_URL).toString());
    const box = await page.locator('header').getByTestId('brand-wordmark').locator('svg').boundingBox();
    expect(box).not.toBeNull();
    heights.push(Math.round(box!.height));
  }
  expect(new Set(heights).size).toBe(1);
});

// Review of #634: on phones the whole wordmark fits beside the right-hand controls. A new header
// button that clips the name back to "FES" fails here. The flag is in the name, so no mark sits beside it.
async function expectWholeWordmark(page: Page) {
  const header = page.locator('header');
  await expect(header.getByTestId('brand-mark')).toHaveCount(0);
  const word = await header.getByTestId('brand-wordmark').locator('svg').boundingBox();
  const left = await header.locator('> div').first().boundingBox();
  expect(word).not.toBeNull();
  expect(left).not.toBeNull();
  expect(word!.x + word!.width).toBeLessThanOrEqual(left!.x + left!.width + 0.5);
}

// The left section clips its overflow on phones, so the ring must be drawn inside it to be seen.
for (const width of [320, 390]) {
  test(`keyboard focus ring on the home link is not clipped at ${width} px`, async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('festie_onboarding_completed', 'true'));
    await page.setViewportSize({ width, height: 800 });
    await page.goto(new URL('/', BASE_URL).toString());
    const home = page.locator('header').getByRole('link', { name: 'FESTIE home', exact: true });
    await expect(home).toBeVisible();
    // A key press first, so the browser treats the focus that follows as keyboard focus.
    await page.keyboard.press('Tab');
    await home.focus();
    const ring = await home.evaluate((link) => {
      const style = getComputedStyle(link);
      const reach = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
      const box = link.getBoundingClientRect();
      const clip = document.querySelector('header > div')!.getBoundingClientRect();
      return {
        style: style.outlineStyle,
        width: style.outlineWidth,
        clipped: Math.max(
          clip.left - (box.left - reach),
          clip.top - (box.top - reach),
          box.right + reach - clip.right,
          box.bottom + reach - clip.bottom,
        ),
      };
    });
    expect(ring).toMatchObject({ style: 'solid', width: '2px' });
    expect(ring.clipped).toBeLessThanOrEqual(0.5);
  });
}

// 389 px is the narrowest width that shows the Now & Next label, so it leaves the name the least room.
for (const width of [320, 360, 375, 389, 390]) {
  test(`guest header shows the whole wordmark without the mark at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(new URL('/', BASE_URL).toString());
    await expectWholeWordmark(page);
  });

  test(`signed-in header shows the whole wordmark without the mark at ${width} px`, async ({ page }) => {
    const username = `brandhdr${width}_${Date.now()}`;
    const res = await page.request.post(new URL('/api/v1/auth/register', BASE_URL).toString(), {
      headers: { 'content-type': 'application/json', 'x-festie-request': '1' },
      data: {
        username,
        password: 'Brand-header-check-1',
        confirmPassword: 'Brand-header-check-1',
        dateOfBirth: '1995-01-01',
        tosAccepted: true,
        email: `${username}@example.com`,
      },
    });
    expect(res.ok(), `registration failed (${res.status()})`).toBe(true);
    await page.setViewportSize({ width, height: 800 });
    await page.goto(new URL('/', BASE_URL).toString());
    await expect(page.getByTestId('profile-badge')).toBeVisible();
    await expectWholeWordmark(page);
  });
}
