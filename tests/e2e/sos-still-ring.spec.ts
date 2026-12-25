/**
 * While a friend's SOS is open, the SOS button keeps a still red ring after its three beats, and with Reduce Motion
 * it shows only that ring. Read from the built page, because a class that Tailwind leaves out still stands in the DOM.
 */
import { test, expect, registerViaApi, createCrewViaApi, signIn, openUserContext } from './fixtures.js';

const HEADERS = { 'content-type': 'application/json', 'x-festie-request': '1' };

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`the SOS button keeps a still ring while a friend needs help (motion: ${reducedMotion})`, async ({ app, page, browser }) => {
    await page.emulateMedia({ reducedMotion });
    const username = `ring_${Date.now()}`;
    await registerViaApi(page.context(), app, username);
    const crew = await createCrewViaApi(page.context(), app, `ring crew ${Date.now()}`);
    await signIn(page, app, username);

    const friend = await openUserContext(browser);
    await registerViaApi(friend, app, `friend_${Date.now()}`);
    const joined = await friend.request.post(`${app.baseUrl}/api/v1/crews/join`, {
      headers: HEADERS,
      data: { inviteCode: crew.inviteCode },
    });
    expect(joined.ok(), `join failed (${joined.status()})`).toBe(true);

    await page.goto(`${app.baseUrl}/crew`);
    const sos = page.getByTestId('sos-control');
    await expect(sos).toBeVisible();
    await expect(sos).toHaveCSS('box-shadow', 'none');

    const raised = await friend.request.post(`${app.baseUrl}/api/v1/crews/${crew.id}/sos`, { headers: HEADERS, data: {} });
    expect(raised.ok(), `SOS failed (${raised.status()})`).toBe(true);
    await expect(sos).toHaveClass(/sos-fab-static-ring/, { timeout: 20_000 });
    if (reducedMotion === 'no-preference') {
      expect(await sos.evaluate((el) => el.getAnimations().map((a) => (a as CSSAnimation).animationName))).toContain('sos-fab-pulse');
    }
    await expect.poll(() => sos.evaluate((el) => el.getAnimations().length), { timeout: 10_000 }).toBe(0);
    await expect(sos).toHaveCSS('box-shadow', /0px 0px 0px 3px/);
    await friend.close();
  });
}
