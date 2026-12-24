import { test, expect, registerViaApi, signIn } from './fixtures';

// The account page mounts the sections below the first screen only when they come near the viewport. A deep link
// must mount its target first, then scroll to it and keep it in view while the sections above settle.
const MOBILE = { width: 390, height: 844 };

test.describe('account deep links', () => {
  test.use({ viewport: MOBILE });

  test.beforeEach(async ({ app, page }) => {
    const username = `deeplink_${Date.now()}`;
    await registerViaApi(page.context(), app, username);
    await signIn(page, app, username);
  });

  for (const [hash, heading] of [
    ['danger', 'Danger zone'],
    ['notifications', 'Notification settings'],
  ] as const) {
    test(`/account#${hash} scrolls to a mounted section`, async ({ app, page }) => {
      await page.goto(`${app.baseUrl}/account#${hash}`);
      const section = page.locator(`#${hash}`);

      await expect(section.getByRole('heading', { level: 2, name: heading })).toBeInViewport();
      // The empty box that holds the place of an unmounted section is gone, and real content sits under the heading.
      await expect(section.locator('[aria-hidden="true"][style*="min-height"]')).toHaveCount(0);
      await expect(section.locator(':scope > :not(h2)').first()).toBeVisible();
      await expect(section).toBeFocused();
    });
  }
});
