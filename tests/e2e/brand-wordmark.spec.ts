import { test, expect } from '@playwright/test';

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
