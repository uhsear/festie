import { test, expect } from '@playwright/test';

// DP-72: the auth screens draw the Daylight mark inline, in the Daylight token fills.
const BASE_URL = process.env.BASE_URL || 'http://localhost:4000';

test('login draws the Daylight mark inline in Daylight', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'festie-ui-theme-v1',
      JSON.stringify({ state: { theme: 'daylight', followSystemTheme: false }, version: 0 }),
    );
  });
  await page.goto(new URL('/login', BASE_URL).toString());
  const mark = page.getByTestId('brand-mark');
  await expect(mark).toBeVisible();
  await expect(mark.locator('path').nth(3)).toHaveAttribute('fill', /^#/);
  await expect(page.locator('img[src*="favicon"]')).toHaveCount(0);
});
