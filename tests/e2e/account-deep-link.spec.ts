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

for (const [width, height] of [[390, 844], [1280, 800]] as const) {
  test(`the menu rows open their section when the page is already open at ${width}px`, async ({ app, page }) => {
    await page.setViewportSize({ width, height });
    const username = `menurow_${Date.now()}`;
    await registerViaApi(page.context(), app, username);
    await signIn(page, app, username);
    await page.goto(`${app.baseUrl}/account`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    // Help comes twice: the second press finds #help already in the URL.
    for (const [row, id] of [['Help', 'help'], ['Download my data', 'offline'], ['Help', 'help'], ['Help', 'help']] as const) {
      await page.locator('#main-content').hover();
      await page.mouse.wheel(0, -20_000);
      await expect(page.getByRole('heading', { level: 1 })).toBeInViewport();
      await page.getByTestId('profile-badge').click();
      await page.getByTestId('account-section').getByRole('button', { name: row }).click();
      await expect(page).toHaveURL(new RegExp(`/account#${id}$`));
      // The pin holds the section for two seconds while the ones above it load. Then its heading stands where the pin left it.
      await page.waitForTimeout(2200);
      const top = await page.evaluate((target) => {
        const section = document.getElementById(target)!;
        let box = section.parentElement!;
        while (!/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement!;
        const atEnd = box.scrollTop + box.clientHeight >= box.scrollHeight - 2;
        return atEnd ? 0 : section.getBoundingClientRect().top - box.getBoundingClientRect().top;
      }, id);
      expect(Math.abs(top), `${row} leaves its section ${top}px from the top`).toBeLessThanOrEqual(24);
      await expect(page.locator(`#${id} h2`).first()).toBeInViewport();
    }
  });
}
