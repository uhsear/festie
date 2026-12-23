import { test, expect } from '@playwright/test';

// DP-72: the auth screens draw the name inline, in the Daylight token fills.
const BASE_URL = process.env.BASE_URL || 'http://localhost:4000';

test('login draws the Daylight name inline in Daylight, with no mark beside it', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'festie-ui-theme-v1',
      JSON.stringify({ state: { theme: 'daylight', followSystemTheme: false }, version: 0 }),
    );
  });
  await page.goto(new URL('/login', BASE_URL).toString());
  const name = page.getByRole('link', { name: 'Festie home', exact: true }).getByTestId('brand-wordmark');
  await expect(name).toBeVisible();
  await expect(name.locator('path')).toHaveCount(2);
  for (const path of await name.locator('path').all()) await expect(path).toHaveAttribute('fill', '#0b0b12');
  await expect(page.getByTestId('brand-mark')).toHaveCount(0);
  await expect(page.locator('img[src*="favicon"]')).toHaveCount(0);
});
