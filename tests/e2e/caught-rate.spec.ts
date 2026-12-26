/**
 * "What you caught" and "Rate your night" on a small phone, a phone and a computer, at 100 and 200 % text, in both
 * themes: the question, both answers and all five steps must be in sight, and nothing may run off the side. Only a real
 * browser has the layout.
 */
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';

import { API_HEADERS, expect, registerViaApi, test } from './fixtures.js';

// Saturday, after Delta: every set has ended and the festival still runs.
const AFTER_THE_LAST_SET = new Date('2026-06-06T21:00:00');
const STEPS = ['Nope', 'Meh', 'Okay', 'Good', 'Fire'];

const SIZES = [
  { name: '320', width: 320, height: 568, text: 100 },
  { name: '320 at 200 % text', width: 320, height: 568, text: 200 },
  { name: '320 at 200 % zoom', width: 160, height: 284, text: 100 },
  { name: '390', width: 390, height: 844, text: 100 },
  { name: '390 at 200 % text', width: 390, height: 844, text: 200 },
  { name: '768', width: 768, height: 1024, text: 100 },
  { name: '768 at 200 % text', width: 768, height: 1024, text: 200 },
  { name: '1280', width: 1280, height: 800, text: 100 },
  { name: '1280 at 200 % text', width: 1280, height: 800, text: 200 },
] as const;

/** A person who picked Alpha, Beta and Delta, and who added Gamma as seen. */
async function open(page: Page, app: { baseUrl: string }, path: string, theme: 'stage' | 'daylight', text = 100, motion: 'reduce' | 'no-preference' = 'reduce') {
  const context = page.context();
  await registerViaApi(context, app, `caught_${Date.now()}`);
  const joined = await context.request.post(`${app.baseUrl}/api/v1/profiles`, { headers: API_HEADERS, data: { festivalId: 'fest-1' } });
  const { data } = (await joined.json()) as { data: { id: string } };
  const picked = await context.request.put(`${app.baseUrl}/api/v1/profiles/${data.id}`, {
    headers: API_HEADERS,
    data: { picks: { 'set-a': 'must', 'set-b': 'want-to-see', 'set-d': 'maybe' } },
  });
  expect(picked.ok(), await picked.text()).toBe(true);
  const added = await context.request.put(`${app.baseUrl}/api/v1/ratings/set-c/caught`, { headers: API_HEADERS, data: { caught: true } });
  expect(added.ok(), await added.text()).toBe(true);

  await page.emulateMedia({ reducedMotion: motion });
  await page.clock.setSystemTime(AFTER_THE_LAST_SET);
  await page.addInitScript(
    ([look, size]) => {
      localStorage.setItem('festie-ui-theme-v1', JSON.stringify({ state: { theme: look, followSystemTheme: false }, version: 0 }));
      document.addEventListener('DOMContentLoaded', () => (document.documentElement.style.fontSize = `${size}%`));
    },
    [theme, text] as const,
  );
  await page.goto(`${app.baseUrl}${path}`);
}

/** The page does not scroll sideways, and no control or text of it is cut by a side. */
async function fitsTheWidth(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  const cut = await page.locator('main').locator('button, a, h1, h2, p, input').evaluateAll((all) =>
    all
      .filter((el) => {
        const { left, right, width } = el.getBoundingClientRect();
        return width > 1 && (left < -1 || right > window.innerWidth + 1);
      })
      .map((el) => el.getAttribute('aria-label') ?? el.textContent),
  );
  expect(cut).toEqual([]);
}

/** Wholly between the two sides of the window, and a finger can reach its middle. */
async function reachable(page: Page, control: Locator) {
  await control.scrollIntoViewIfNeeded();
  const box = (await control.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(Math.floor(box.x + box.width)).toBeLessThanOrEqual(page.viewportSize()!.width);
  await control.click({ trial: true, timeout: 3000 });
}

/** Every rating and mark that the page sends. */
function savesOf(page: Page) {
  const saves: string[] = [];
  page.on('request', (r) => {
    const set = /\/ratings\/(set-.*)/.exec(r.url());
    if (set && r.method() !== 'GET') saves.push(`${set[1]} ${r.postData()}`);
  });
  return saves;
}

const covers = async (a: Locator, b: Locator) => {
  const [p, q] = [(await a.boundingBox())!, (await b.boundingBox())!];
  return p.y < q.y + q.height - 1 && q.y < p.y + p.height - 1;
};

for (const theme of ['stage', 'daylight'] as const) {
  for (const size of SIZES) {
    test.describe(`${size.name}, ${theme}`, () => {
      test.use({ viewport: { width: size.width, height: size.height } });
      const picture = (name: string) => `output/caught-rate/${test.info().project.name}-${name}-${size.name.replace(/\W+/g, '-')}-${theme}.png`;

      test('Rate your night keeps the question, the answers and the five steps in sight', async ({ app, page }) => {
        await open(page, app, '/rate', theme, size.text);
        const question = page.getByText('Did you see it?', { exact: true });
        await expect(question).toBeVisible();
        const missed = page.getByRole('button', { name: 'Missed it' });
        const saw = page.getByRole('button', { name: 'Saw it' });
        await fitsTheWidth(page);
        await page.screenshot({ path: picture('rate-1') });
        const dock = page.getByRole('group', { name: 'Did you see it?' });
        // Before any scroll: nothing over the question, and at normal text the question and both answers whole.
        expect(await covers(question, dock)).toBe(false);
        if (size.text === 100 && size.width >= 320) {
          for (const part of [question, missed, saw]) await expect(part).toBeInViewport({ ratio: 1 });
        }
        await question.scrollIntoViewIfNeeded();
        expect(await covers(question, dock)).toBe(false);
        for (const answer of [missed, saw]) await reachable(page, answer);

        await saw.click();
        const how = page.getByText('How was it?', { exact: true });
        await expect(how).toBeVisible();
        const steps = page.getByRole('button', { name: /\(\d of 5\)/ });
        await expect(steps).toHaveCount(STEPS.length);
        await fitsTheWidth(page);
        await page.screenshot({ path: picture('rate-2') });
        if (size.text === 100 && size.width >= 320) {
          await expect(how).toBeInViewport({ ratio: 1 });
          for (const step of await steps.all()) await expect(step).toBeInViewport({ ratio: 1 });
        }
        for (const [i, step] of (await steps.all()).entries()) {
          await expect(step).toContainText(STEPS[i]!);
          await reachable(page, step);
        }
        expect((await new AxeBuilder({ page }).include('main').analyze()).violations).toEqual([]);
      });

      test('What you caught keeps every row and all five steps whole', async ({ app, page }) => {
        await open(page, app, '/caught', theme, size.text);
        const saw = page.getByRole('button', { name: 'Saw it, Alpha' });
        await expect(saw).toBeVisible();
        await expect(page.getByRole('button', { name: 'Remove Gamma' })).toBeVisible();
        await fitsTheWidth(page);
        for (const control of [saw, page.getByRole('button', { name: 'Missed it, Alpha' }), page.getByRole('button', { name: 'Remove Gamma' })]) {
          await reachable(page, control);
        }
        await saw.click();
        const steps = page.getByRole('group', { name: 'Rate Alpha' }).getByRole('button');
        await expect(steps).toHaveCount(STEPS.length);
        await fitsTheWidth(page);
        for (const step of await steps.all()) await reachable(page, step);
        await page.screenshot({ path: picture('caught-1'), fullPage: true });

        await steps.last().click();
        const pill = page.getByRole('button', { name: 'Your rating for Alpha: Fire. Change' });
        await expect(pill).toBeFocused();

        // At 160 wide the page scrolls this button to where the step was, faster than a person could.
        await page.waitForTimeout(450);
        await page.getByRole('button', { name: 'Add a set I caught' }).click();
        await page.getByRole('searchbox', { name: 'Add a set I caught' }).fill('zzz');
        await expect(page.getByText(/^No sets match "zzz"/)).toBeVisible();
        await fitsTheWidth(page);
        await page.evaluate(() => document.querySelectorAll('*').forEach((el) => (el.scrollTop = 0)));
        await page.screenshot({ path: picture('caught-2') });
        expect((await new AxeBuilder({ page }).include('main').analyze()).violations).toEqual([]);
      });
    });
  }
}

test.describe('a phone held sideways', () => {
  test.use({ viewport: { width: 568, height: 320 } });

  test('the two answers do not cover the question', async ({ app, page }) => {
    await open(page, app, '/rate', 'stage');
    const question = page.getByText('Did you see it?', { exact: true });
    await question.scrollIntoViewIfNeeded();
    for (const name of ['Missed it', 'Saw it']) {
      const answer = page.getByRole('button', { name });
      expect(await covers(question, answer)).toBe(false);
      await reachable(page, answer);
    }
  });
});

for (const [width, height] of [[320, 568], [568, 320], [1280, 800]] as const) {
  for (const by of ['mouse', 'touch'] as const) {
    test.describe(`a double tap by ${by}, ${width} by ${height}`, () => {
      test.use({ viewport: { width, height }, hasTouch: by === 'touch' });

      for (const [answer, saved, question] of [
        ['Saw it', 'set-d/caught {"caught":true}', 'How was it?'],
        ['Missed it', 'set-d/caught {"caught":false}', 'Did you see it?'],
      ] as const) {
        test(`${answer} answers one question only`, async ({ app, page }) => {
          await open(page, app, '/rate', 'stage');
          const saves = savesOf(page);
          const button = page.getByRole('button', { name: answer });
          await button.scrollIntoViewIfNeeded();
          const box = (await button.boundingBox())!;
          const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
          for (let i = 0; i < 2; i++) {
            await (by === 'touch' ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
            await page.waitForTimeout(120);
          }
          await page.waitForTimeout(900);
          expect(saves).toEqual([saved]);
          await expect(page.getByText(question, { exact: true })).toBeVisible();
          await expect(page.getByRole('heading', { name: answer === 'Saw it' ? 'Delta' : 'Alpha' })).toBeVisible();
        });
      }
    });
  }
}

/** Two presses on the middle of a button, as fast as a person makes them. */
async function doubleTap(page: Page, button: Locator, by: 'mouse' | 'touch') {
  await button.scrollIntoViewIfNeeded();
  const box = (await button.boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  for (let i = 0; i < 2; i++) {
    await (by === 'touch' ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
    await page.waitForTimeout(120);
  }
}

/** The rating of a set as the server has it. */
async function savedRating(page: Page, app: { baseUrl: string }, setId: string) {
  const { data } = (await (await page.context().request.get(`${app.baseUrl}/api/v1/ratings/wrap/fest-1`)).json()) as {
    data: { planned: { setId: string; rating: number | null }[]; caughtExtra: { setId: string; rating: number | null }[] };
  };
  return [...data.planned, ...data.caughtExtra].find((s) => s.setId === setId)?.rating;
}

for (const by of ['mouse', 'touch'] as const) {
  test.describe(`a double tap by ${by} on a rating step`, () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: by === 'touch' });

    for (const net of ['online', 'offline'] as const) {
      test(`Rate your night keeps the rating and goes on, ${net}`, async ({ app, page }) => {
        // With motion, because then the step stays for 0.3 seconds and the second tap reaches it.
        await open(page, app, '/rate', 'stage', 100, 'no-preference');
        await page.getByRole('button', { name: 'Saw it' }).click();
        await page.waitForTimeout(700);
        if (net === 'offline') await page.context().setOffline(true);
        await doubleTap(page, page.getByRole('button', { name: /^Fire/ }), by);
        await expect(page.getByRole('heading', { name: 'Alpha' })).toBeVisible();
        await page.context().setOffline(false);
        await expect.poll(() => savedRating(page, app, 'set-d'), { timeout: 15_000 }).toBe(5);
      });

      test(`What you caught keeps the rating, ${net}`, async ({ app, page }) => {
        await open(page, app, '/caught', 'stage', 100, 'no-preference');
        const step = page.getByRole('group', { name: 'Rate Gamma' }).getByRole('button', { name: /^Nope/ });
        await expect(step).toBeVisible();
        await page.waitForTimeout(500);
        if (net === 'offline') await page.context().setOffline(true);
        // The pill comes where the first step was, and the second tap must not open it again.
        await doubleTap(page, step, by);
        await expect(page.getByRole('button', { name: 'Your rating for Gamma: Nope. Change' })).toBeVisible();
        await page.context().setOffline(false);
        await expect.poll(() => savedRating(page, app, 'set-c'), { timeout: 15_000 }).toBe(1);
      });
    }
  });
}

for (const [width, height] of [[320, 568], [390, 844]] as const) {
  test(`a long artist name stays centred and the answers stay off the question, ${width} by ${height}`, async ({ app, page }) => {
    await page.setViewportSize({ width, height });
    await page.route('**/ratings/wrap/**', async (route) => {
      const response = await route.fetch();
      const body = await response.text();
      await route.fulfill({ response, body: body.replaceAll('"Delta"', '"The Extraordinary Midnight Orchestra of Delta and Friends"') });
    });
    await open(page, app, '/rate', 'stage');
    const name = page.getByRole('heading', { name: /Extraordinary/ });
    await expect(name).toBeVisible();
    await expect(name.getByRole('button')).toHaveCSS('text-align', 'center');
    expect(await covers(page.getByText('Did you see it?', { exact: true }), page.getByRole('group', { name: 'Did you see it?' }))).toBe(false);
    await page.screenshot({ path: `output/caught-rate/${test.info().project.name}-long-name-${width}.png` });
    await reachable(page, page.getByRole('button', { name: 'Saw it' }));
  });
}

test.describe('390 by 844', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('Back in the browser goes one step back, and a set added as seen opens on its five steps', async ({ app, page }) => {
    await open(page, app, '/rate', 'stage');
    // The last day comes first, then the start time: Delta, Alpha, Beta, Gamma.
    await expect(page.getByRole('heading', { name: 'Delta' })).toBeVisible();
    await page.getByRole('button', { name: 'Missed it' }).click();
    await expect(page.getByRole('heading', { name: 'Alpha' })).toBeFocused();
    await page.goBack();
    await expect(page.getByRole('heading', { name: 'Delta' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Missed it' })).toHaveAttribute('aria-pressed', 'true');
    for (const next of ['Alpha', 'Beta', 'Gamma']) {
      await page.getByRole('button', { name: 'Skip' }).click();
      await expect(page.getByRole('heading', { name: next })).toBeVisible();
    }
    await expect(page.getByText('How was it?', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Saw it' })).toHaveCount(0);
  });

  /** The server answers for the list after `ms`, with what it knew when it was asked. */
  const slowList = (page: Page, ms: number) =>
    page.route('**/ratings/wrap/**', async (route) => {
      const response = await route.fetch();
      await new Promise((done) => setTimeout(done, ms));
      await route.fulfill({ response });
    });

  test('a mark stays when a list that was asked for before arrives after it', async ({ app, page }) => {
    await open(page, app, '/caught', 'stage');
    const saw = page.getByRole('button', { name: 'Saw it, Alpha' });
    await expect(saw).toBeVisible();
    await page.getByRole('link', { name: 'Back to picks' }).click();
    await expect(saw).toHaveCount(0);
    await slowList(page, 1500);
    const asked = page.waitForRequest('**/ratings/wrap/**');
    await page.goBack();
    await asked;
    await saw.click();
    await expect(saw).toHaveAttribute('aria-pressed', 'true');
    await page.waitForTimeout(2200);
    await expect(saw).toHaveAttribute('aria-pressed', 'true');
  });

  test('a mark that the server refuses is taken back, also when a rating follows at once', async ({ app, page }) => {
    await open(page, app, '/caught', 'stage');
    const missed = page.getByRole('button', { name: 'Missed it, Alpha' });
    await expect(missed).toHaveAttribute('aria-pressed', 'false');
    await page.route('**/api/v1/ratings/set-a/caught', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }));
    await slowList(page, 1500);
    const askedAgain = page.waitForRequest('**/ratings/wrap/**');
    await missed.click();
    await askedAgain;
    await page.getByRole('group', { name: 'Rate Gamma' }).getByRole('button', { name: /^Good/ }).click();
    await expect(page.getByRole('button', { name: 'Your rating for Gamma: Good. Change' })).toBeVisible();
    await page.waitForTimeout(2200);
    await expect(missed).toHaveAttribute('aria-pressed', 'false');
  });

  test('a rating that the server refuses leaves the old one and says so', async ({ app, page }) => {
    await open(page, app, '/caught', 'stage');
    const steps = page.getByRole('group', { name: 'Rate Gamma' });
    await steps.getByRole('button', { name: /^Good/ }).click();
    const pill = page.getByRole('button', { name: 'Your rating for Gamma: Good. Change' });
    await pill.click();
    await page.route('**/api/v1/ratings/set-c', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }));
    // The first step opens where the pill was, and a press there within 0.4 seconds counts as a double tap.
    await page.waitForTimeout(450);
    await steps.getByRole('button', { name: /^Nope/ }).click();
    await expect(page.getByText(/went wrong on our side|Couldn't save your rating/).first()).toBeVisible();
    await expect(steps.getByRole('button', { name: /^Good/ })).toHaveAttribute('aria-pressed', 'true');
    await page.reload();
    await expect(pill).toBeVisible();
  });
});
