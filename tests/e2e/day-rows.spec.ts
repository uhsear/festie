/**
 * The rows of a set (packages/web/src/components/day) in a real browser: the open pills make their row taller, so
 * closing them moves the rows below. A press must reach what the person aimed at. jsdom has no layout and cannot see this.
 *
 * No screen uses the rows yet, so this reads their stories. Build them first:
 * `pnpm --dir packages --filter @festie/web build-storybook`. It needs no server and no database.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { test, expect, type Locator, type Page } from '@playwright/test';

const STORIES = path.resolve('packages/web/storybook-static');
const ORIGIN = 'http://localhost:6006';
const WIDTHS = [320, 390, 1280];
/** Past the time in which a press is still the second half of a double click. */
const SETTLED_MS = 400;
/** The guard of PickMark. A second press must begin within it, or the test proves nothing. */
const GUARD_MS = 300;

declare global {
  interface Window {
    clicked: string[];
    /** The clicks that went through to their target: a press that the guard stops is not here. */
    acted: string[];
    /** From the click of the first press to the start of the second. */
    gap: number;
  }
}

test.beforeAll(() => {
  if (!existsSync(path.join(STORIES, 'iframe.html'))) {
    throw new Error('No stories. Run `pnpm --dir packages --filter @festie/web build-storybook` first.');
  }
});

async function openStory(page: Page, story: 'set-rows' | 'time-rows' | 'leads', width: number, textPercent = 100) {
  await page.route(`${ORIGIN}/**`, (route) => {
    const file = path.join(STORIES, decodeURIComponent(new URL(route.request().url()).pathname));
    return existsSync(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404 });
  });
  await page.setViewportSize({ width, height: 1200 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${ORIGIN}/iframe.html?id=day-rows--${story}&viewMode=story`);
  await page.getByRole('button').first().waitFor();
  await page.evaluate((percent) => {
    document.documentElement.style.fontSize = `${percent}%`;
    // The page of the app has 16px at its sides.
    document.querySelector<HTMLElement>('.p-8')!.style.padding = '16px';
    window.clicked = [];
    document.addEventListener('click', (e) => {
      window.clicked.push((e.target as Element).closest('button')?.getAttribute('aria-label') ?? 'no button');
    }, true);
  }, textPercent);
}

const clicked = (page: Page) => page.evaluate(() => window.clicked);
const pills = (page: Page, name: string) => page.getByRole('group', { name: `Pick for ${name}` });

async function openKilo(page: Page) {
  await page.getByRole('button', { name: 'Kilo, your pick: Want. Change' }).click();
  await expect(pills(page, 'Kilo')).toBeVisible();
  await page.waitForTimeout(SETTLED_MS);
  await page.evaluate(() => void (window.clicked = []));
}

/** What a person can aim at below the open row, and the pills that must be open after the press. */
const TARGETS = [
  { name: 'Papa, 6:05 PM to 7:15 PM, Forest Stage', opens: null },
  { name: 'Pick Papa', opens: 'Papa' },
  { name: 'Gamma, your pick: Maybe, waiting to sync. Change', opens: 'Gamma' },
];

type Press = (page: Page, x: number, y: number, stillThere: () => Promise<void>) => Promise<void>;
const mouse: Press = async (page, x, y, stillThere) => {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await stillThere();
  await page.mouse.up();
};
/** Real touch and pen input, held long enough to see the page between press and release. Chromium only. */
const touch: Press = async (page, x, y, stillThere) => {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await stillThere();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
};
const pen: Press = async (page, x, y, stillThere) => {
  const cdp = await page.context().newCDPSession(page);
  const at = { x, y, button: 'left', clickCount: 1, pointerType: 'pen' } as const;
  await cdp.send('Input.dispatchMouseEvent', { ...at, type: 'mousePressed' });
  await stillThere();
  await cdp.send('Input.dispatchMouseEvent', { ...at, type: 'mouseReleased' });
};

/** Presses each target with the pills of Kilo open: the page stands still until the release, and only the target acts. */
async function pressReachesItsTarget(page: Page, width: number, press: Press) {
  for (const { name, opens } of TARGETS) {
    await openStory(page, 'set-rows', width);
    await openKilo(page);
    const target = page.getByRole('button', { name, exact: true });
    const box = (await target.boundingBox())!;
    // The middle of a sign. A row is pressed on its name, because its sign lies over its end.
    const [x, y] = opens ? [box.x + box.width / 2, box.y + box.height / 2] : [box.x + 70, box.y + 20];
    await press(page, x, y, async () => {
      await page.waitForTimeout(90);
      expect((await target.boundingBox())!.y, `${name} stands still under the press`).toBe(box.y);
    });
    await expect(pills(page, 'Kilo')).toHaveCount(0);
    expect(await clicked(page)).toEqual([name]);
    await expect(page.getByRole('group')).toHaveCount(opens ? 1 : 0);
    if (opens) await expect(pills(page, opens)).toBeVisible();
  }
}

for (const width of WIDTHS) {
  test.describe(`a press below open pills at ${width}px`, () => {
    test('with a mouse', ({ page }) => pressReachesItsTarget(page, width, mouse));

    test('with a key', async ({ page }) => {
      await openStory(page, 'set-rows', width);
      await openKilo(page);
      await page.getByRole('button', { name: 'Maybe: Kilo' }).focus();
      await page.keyboard.press('Tab');
      await expect(pills(page, 'Kilo')).toHaveCount(0);
      await expect(page.getByRole('button', { name: TARGETS[0]!.name })).toBeFocused();
      await page.keyboard.press('Enter');
      expect(await clicked(page)).toEqual([TARGETS[0]!.name]);
    });
  });

  test.describe(`a touch below open pills at ${width}px`, () => {
    test.use({ hasTouch: true });

    test('a tap reaches what it was aimed at', ({ page }) => pressReachesItsTarget(page, width, (p, x, y) => p.touchscreen.tap(x, y)));

    test('real touch and pen input', async ({ page, browserName }) => {
      test.skip(browserName !== 'chromium', 'The browser protocol for real touch input is in Chromium only.');
      await pressReachesItsTarget(page, width, touch);
      await pressReachesItsTarget(page, width, pen);
    });

    test('a scroll and a cancelled touch act on nothing', async ({ page, browserName }) => {
      test.skip(browserName !== 'chromium', 'The browser protocol for real touch input is in Chromium only.');
      await openStory(page, 'set-rows', width);
      // The app scrolls an inner element and hides the overflow of the body. A story has only the body.
      await page.evaluate(() => void (document.body.style.overflow = 'visible'));
      await page.setViewportSize({ width, height: 400 });
      await openKilo(page);
      const cdp = await page.context().newCDPSession(page);
      const send = (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', x = 0, y = 0) =>
        cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchStart' || type === 'touchMove' ? [{ x, y }] : [] });
      const middle = async (target: Locator) => {
        const box = (await target.boundingBox())!;
        return [box.x + box.width / 2, box.y + box.height / 2] as const;
      };
      const nothingActed = async () => {
        await page.waitForTimeout(100);
        expect(await clicked(page)).toEqual([]);
        await expect(pills(page, 'Kilo')).toBeVisible();
        await expect(page.getByRole('group')).toHaveCount(1);
      };

      const papa = page.getByRole('button', { name: 'Pick Papa' });
      await send('touchStart', ...(await middle(papa)));
      await send('touchCancel');
      await nothingActed();

      const [x, y] = await middle(papa);
      await send('touchStart', x, y);
      for (let step = 1; step <= 8; step += 1) {
        await send('touchMove', x, y - step * 12);
        await page.waitForTimeout(16);
      }
      await send('touchEnd');
      // The row went up with the finger, so this was a scroll.
      await expect.poll(async () => (await middle(papa))[1]).toBeLessThan(y - 40);
      await nothingActed();
    });
  });
}

type Spot = readonly [x: number, y: number];
type Tap = (page: Page, ...at: Spot) => Promise<void>;
const TAPS: Record<string, Tap> = {
  mouse: (page, x, y) => page.mouse.click(x, y),
  touch: (page, x, y) => page.touchscreen.tap(x, y),
};

/**
 * Opens the pills of a row, presses twice at one spot and returns what acted. A slow machine can send the second press
 * after the guard: that run says nothing, so it starts again.
 */
async function pressTwice(page: Page, story: 'set-rows' | 'time-rows', width: number, sign: string, gapMs: number, tap: Tap, spot: () => Promise<Spot>, prepare = async () => {}) {
  for (let run = 1; run <= 5; run += 1) {
    await openStory(page, story, width);
    await prepare();
    await page.getByRole('button', { name: sign }).click();
    await expect(page.getByRole('group')).toHaveCount(1);
    await page.waitForTimeout(SETTLED_MS);
    const at = await spot();
    await page.evaluate(() => {
      let first = 0;
      window.acted = [];
      window.gap = 0;
      document.addEventListener('click', (e) => void (first ||= e.timeStamp), true);
      document.addEventListener('pointerdown', (e) => void (first && (window.gap ||= e.timeStamp - first)), true);
      window.addEventListener('click', (e) => {
        window.acted.push((e.target as Element).closest('button')?.getAttribute('aria-label') ?? 'no button');
      });
    });
    const start = Date.now();
    await tap(page, ...at);
    await expect(page.getByRole('group')).toHaveCount(0);
    // What the second press would reach.
    const below = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('button')?.getAttribute('aria-label') ?? null, at);
    await page.waitForTimeout(Math.max(0, gapMs - (Date.now() - start)));
    await tap(page, ...at);
    await page.waitForTimeout(80);
    const { acted, gap } = await page.evaluate(() => ({ acted: window.acted, gap: window.gap }));
    expect(gap, 'the second press began').toBeGreaterThan(0);
    if (gap < GUARD_MS) return { acted, at, below };
  }
  throw new Error(`The second press never began within ${GUARD_MS} ms. This machine is too slow for the test.`);
}

for (const width of [320, 390]) {
  for (const [kind, tap] of Object.entries(TAPS)) {
    test.describe(`two quick presses at one spot with ${kind} at ${width}px`, () => {
      test.use({ hasTouch: kind === 'touch' });

      for (const [story, sign, name] of [
        ['set-rows', 'Pick Papa', 'Papa'],
        ['time-rows', 'Alpha, your pick: Must. Change', 'Alpha'],
      ] as const) {
        test(`on a pill of ${story} only pick`, async ({ page }) => {
          for (const gapMs of [60, 120, 250]) {
            const pill = `Maybe: ${name}`;
            const { acted, at, below } = await pressTwice(page, story, width, sign, gapMs, tap, async () => {
              const box = (await page.getByRole('button', { name: pill }).boundingBox())!;
              return [box.x + box.width / 2, box.y + box.height / 2];
            });
            expect(below, 'another set lies there now').not.toContain(name);
            expect(acted, `after ${gapMs} ms`).toEqual([pill]);
            await expect(page.getByRole('group')).toHaveCount(0);
            // One press after that time means it.
            await page.waitForTimeout(SETTLED_MS);
            await tap(page, ...at);
            await expect.poll(() => page.evaluate(() => window.acted)).toEqual([pill, below]);
          }
        });
      }

      test('on a pill of the last row do not press what is below the list', async ({ page }) => {
        const pill = 'Maybe: Papa';
        for (const gapMs of [60, 120, 250]) {
          const { acted, at, below } = await pressTwice(page, 'set-rows', width, 'Pick Papa', gapMs, tap, async () => {
            const box = (await page.getByRole('button', { name: pill }).boundingBox())!;
            return [box.x + box.width / 2, box.y + box.height / 2];
          }, () => page.getByRole('button', { name: /^Papa, \d/ }).evaluate((button) => {
            // Papa becomes the last row, and a button of the screen follows the list.
            const row = button.parentElement!;
            for (let next = row.nextElementSibling; next; next = next.nextElementSibling) (next as HTMLElement).style.display = 'none';
            const after = document.createElement('button');
            after.setAttribute('aria-label', 'Below the list');
            after.style.cssText = 'display:block;width:100%;height:160px';
            row.parentElement!.after(after);
          }));
          expect(below).toBe('Below the list');
          expect(acted, `after ${gapMs} ms`).toEqual([pill]);
          await page.waitForTimeout(SETTLED_MS);
          await tap(page, ...at);
          await expect.poll(() => page.evaluate(() => window.acted)).toEqual([pill, below]);
        }
      });

      test('on a time row below open pills open that set alone', async ({ page }) => {
        for (const gapMs of [60, 120, 250]) {
          const { acted, below } = await pressTwice(page, 'time-rows', width, 'Pick Mike', gapMs, tap, async () => {
            const box = (await page.getByRole('button', { name: /^Echo, \d/ }).boundingBox())!;
            return [box.x + 70, box.y + box.height - 8];
          });
          expect(below, 'the next set lies there now').not.toMatch(/^Echo/);
          expect(acted, `after ${gapMs} ms`).toEqual([expect.stringMatching(/^Echo/)]);
        }
      });
    });
  }
}

test('the answer of the lead is 32px under 360px and 48px from there', async ({ page }) => {
  for (const [width, size] of [[320, '32px'], [359, '32px'], [360, '48px']] as const) {
    await openStory(page, 'leads', width);
    await expect(page.getByText('in 40 min').last()).toHaveCSS('font-size', size, { timeout: 2000 });
  }
});

test('a held Enter acts once, and a new press acts at once', async ({ page }) => {
  await openStory(page, 'set-rows', 390);
  const hold = async () => {
    for (let i = 0; i < 4; i += 1) await page.keyboard.down('Enter');
    await page.keyboard.up('Enter');
  };
  await page.getByRole('button', { name: 'Kilo, your pick: Want. Change' }).focus();
  await hold();
  const want = page.getByRole('button', { name: 'Want to See: Kilo' });
  await expect(want).toBeFocused();
  await expect(want).toHaveAttribute('aria-pressed', 'true');

  await hold();
  await expect(page.getByRole('button', { name: 'Pick Kilo' })).toBeFocused();
  await expect(page.getByRole('group')).toHaveCount(0);
  expect(await clicked(page)).toEqual(['Kilo, your pick: Want. Change', 'Want to See: Kilo']);
});

test('at 320px and 200% text the pills stay in their column and every sign stands at the right', async ({ page }) => {
  await openStory(page, 'time-rows', 320, 200);
  const edges = (target: Locator) => target.evaluate((el) => {
    const { left, right } = el.getBoundingClientRect();
    return { left, right };
  });
  // The line of the row ends where its column ends.
  const column = (await edges(page.getByRole('button', { name: /^North gate/ }))).right;
  const flag = await edges(page.locator('.ml-auto > svg'));
  const sign = await edges(page.getByRole('button', { name: 'Pick Mike' }).locator('svg'));
  expect(flag.right).toBeLessThanOrEqual(column + 0.5);
  expect(flag.right).toBeGreaterThan(column - 12);
  expect(Math.abs(flag.right - sign.right)).toBeLessThan(12);

  await page.getByRole('button', { name: 'Pick Mike' }).click();
  for (const name of ['Must See', 'Want to See', 'Maybe']) {
    const pill = page.getByRole('button', { name: `${name}: Mike` });
    expect((await edges(pill)).right, name).toBeLessThanOrEqual(column + 0.5);
    // The word stays whole inside its pill.
    expect(await pill.evaluate((el) => el.scrollWidth <= el.clientWidth), name).toBe(true);
  }
});
