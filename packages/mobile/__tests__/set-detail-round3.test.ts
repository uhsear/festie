import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Priority } from '@festie/shared/types';
import { isRepeatPress, usePickPop, useShownPick } from '../hooks/usePickPop';

const motion = vi.hoisted(() => ({ reduce: false, shared: [] as { value: unknown }[] }));

// No React renderer in this node harness. This one keeps hook state between renders and runs effects after them.
const react = vi.hoisted(() => {
  type Cell = { value?: unknown; deps?: unknown[] };
  let cells: Cell[] = [];
  let at = 0;
  let stale = false;
  let effects: (() => void)[] = [];
  const cell = (first: () => unknown): Cell => {
    if (at === cells.length) cells.push({ value: first() });
    return cells[at++]!;
  };
  const changed = (c: Cell, deps: unknown[]) => !c.deps || deps.some((dep, i) => !Object.is(dep, c.deps![i]));
  return {
    cell,
    unmount: () => void (cells = []),
    render<T>(component: () => T): T {
      let out: T;
      do {
        at = 0;
        stale = false;
        effects = [];
        out = component();
      } while (stale);
      effects.forEach((run) => run());
      return out;
    },
    hooks: {
      useState(first: unknown) {
        const c = cell(() => first);
        const set = (next: unknown) => {
          const value = typeof next === 'function' ? next(c.value) : next;
          stale ||= !Object.is(value, c.value);
          c.value = value;
        };
        return [c.value, set];
      },
      useRef: (first: unknown) => cell(() => ({ current: first })).value,
      useCallback(fn: unknown, deps: unknown[]) {
        const c = cell(() => fn);
        if (changed(c, deps)) Object.assign(c, { value: fn, deps });
        return c.value;
      },
      useEffect(run: () => void, deps: unknown[]) {
        const c = cell(() => undefined);
        if (!changed(c, deps)) return;
        // The deps count only once the effect ran: a render that React repeats runs none.
        effects.push(() => {
          c.deps = deps;
          run();
        });
      },
    },
  };
});
vi.mock('react', () => react.hooks);
vi.mock('react-native',() => ({ Platform: { OS: 'ios' }, Pressable: () => null }));
vi.mock('react-native-reanimated', () => ({
  default: { createAnimatedComponent: (component: unknown) => component },
  Easing: { bezier: () => null },
  interpolateColor: () => '',
  useAnimatedStyle: () => ({}),
  useSharedValue: (value: unknown) =>
    react.cell(() => {
      const shared = { value, set: (next: unknown) => void (shared.value = next) };
      motion.shared.push(shared);
      return shared;
    }).value,
  withSequence: (...steps: unknown[]) => steps,
  withSpring: (to: number) => `spring ${to}`,
  withTiming: (to: number, config: { duration: number }) => `${to} in ${config.duration}`,
}));
vi.mock('../hooks/useTokens', () => ({ useTokens: () => ({ colors: { overlay: {}, border: {} } }) }));
vi.mock('../hooks/useReduceMotion', () => ({ useReduceMotion: () => motion.reduce }));
vi.mock('../lib/priorityColor', () => ({ priorityColor: () => '' }));

// Source-level guards: mobile tests run in plain node with no RN render harness.
const screen = readFileSync(join(__dirname, '..', 'app/set/[setId].tsx'), 'utf8');

/** Mounts a Must button, presses it on or off, and returns its fill and scale values. */
function pressPick(turnsOn: boolean) {
  motion.shared = [];
  react.unmount();
  react.render(() => usePickPop('must', !turnsOn)).play(turnsOn);
  return motion.shared.map((shared) => shared.value);
}

/** The three buttons of the sheet over one stored pick, wired as the screen wires them. Fills read 0 or 1. */
function openSheet(stored: Priority | null = null) {
  motion.reduce = true;
  motion.shared = [];
  react.unmount();
  const Sheet = () => {
    const { shownPick, showUntilSaved } = useShownPick(sheet.stored);
    const must = usePickPop('must', shownPick === 'must');
    const want = usePickPop('want-to-see', shownPick === 'want-to-see');
    const maybe = usePickPop('maybe', shownPick === 'maybe');
    return { shownPick, showUntilSaved, play: { must: must.play, 'want-to-see': want.play, maybe: maybe.play } };
  };
  let view: ReturnType<typeof Sheet>;
  const sheet = {
    stored,
    render: () => void (view = react.render(Sheet)),
    /** Presses an option without a render, and returns how to settle its save. */
    press(value: Priority) {
      const on = view.shownPick !== value;
      const save = Promise.withResolvers<void>();
      view.play[value](on);
      view.showUntilSaved(on ? value : null, save.promise);
      return {
        saved: () => (save.resolve(), save.promise),
        failed: () => (save.reject(new Error('offline')), save.promise.catch(() => {})),
      };
    },
    /** What the buttons say, and the fill of Must, Want and Maybe. Each button has a fill and a scale. */
    look: () => [view.shownPick, ...motion.shared.filter((_, i) => i % 2 === 0).map((fill) => fill.value)],
  };
  sheet.render();
  return sheet;
}

describe('mobile set detail sheet, design sweep round 3', () => {
  it('goes read-only on an archived festival', () => {
    expect(screen).toContain('useFestivalReadOnly()');
    // One guard for the pick, one for the reminder.
    expect(screen.split('if (!set || !currentFestival || readOnly) return;')).toHaveLength(3);
    expect(screen).toContain('disabled={readOnly}');
  });

  it('offers Remove pick, and never locks the pick buttons on the network', () => {
    expect(screen).toContain('label="Remove pick"');
    expect(screen).toMatch(/if \(isRepeat\(value\)\) return;\s*play\(!active\);/);
    expect(screen).not.toMatch(/priorityBusy|<SheetPickButton[^>]*disabled/);
  });

  // The second press of a double tap would remove the pick that the first one made.
  it('ignores a second press on the same option for 400 ms, and never one on another option', () => {
    const last = { value: 'must', at: 1000 } as const;
    expect(isRepeatPress(null, 'must', 1000)).toBe(false);
    expect(isRepeatPress(last, 'must', 1399)).toBe(true);
    expect(isRepeatPress(last, 'must', 1400)).toBe(false);
    expect(isRepeatPress(last, 'want-to-see', 1001)).toBe(false);
  });

  it('fills and pops in the press itself, pops only for a pick, and stays still under reduced motion', () => {
    motion.reduce = false;
    expect(pressPick(true)).toEqual(['1 in 160', ['1.08 in 160', 'spring 1']]);
    expect(pressPick(false)).toEqual(['0 in 160', 1]);
    motion.reduce = true;
    expect(pressPick(true)).toEqual([1, 1]);
  });

  // A first pick joins the festival before it reaches the store, so nothing is stored while these saves run.
  it.each([
    ['in two renders', true],
    ['in one render', false],
  ])('shows only the newest of two first picks, pressed %s', async (_, rendersBetween) => {
    const sheet = openSheet();
    const must = sheet.press('must');
    if (rendersBetween) {
      sheet.render();
      expect(sheet.look()).toEqual(['must', 1, 0, 0]);
    }
    sheet.press('want-to-see');
    sheet.render();
    expect(sheet.look()).toEqual(['want-to-see', 0, 1, 0]);
    await must.failed();
    sheet.render();
    expect(sheet.look()).toEqual(['want-to-see', 0, 1, 0]);
    sheet.stored = 'want-to-see';
    sheet.render();
    expect(sheet.look()).toEqual(['want-to-see', 0, 1, 0]);
  });

  it.each([
    ['after a render', true],
    ['before any render', false],
  ])('empties a button whose save failed %s', async (_, rendersBetween) => {
    const sheet = openSheet();
    const must = sheet.press('must');
    if (rendersBetween) sheet.render();
    await must.failed();
    sheet.render();
    expect(sheet.look()).toEqual([null, 0, 0, 0]);
  });

  it('takes a first pick back while it still saves', async () => {
    const sheet = openSheet();
    sheet.press('must');
    sheet.render();
    const back = sheet.press('must');
    sheet.render();
    expect(sheet.look()).toEqual([null, 0, 0, 0]);
    await back.saved();
    sheet.render();
    expect(sheet.look()).toEqual([null, 0, 0, 0]);
  });

  it('follows the stored pick once it changes, even while a save still runs', () => {
    const sheet = openSheet('must');
    expect(sheet.look()).toEqual(['must', 1, 0, 0]);
    sheet.press('want-to-see');
    sheet.stored = 'want-to-see';
    sheet.render();
    expect(sheet.look()).toEqual(['want-to-see', 0, 1, 0]);
    // A clash card clears the pick.
    sheet.stored = null;
    sheet.render();
    expect(sheet.look()).toEqual([null, 0, 0, 0]);
  });

  it('drives the sheet buttons from the shown pick, and saves a take-back that has no stored pick to clear', () => {
    expect(screen).toContain('useShownPick(myPick)');
    expect(screen).toContain('const active = shownPick === option.value;');
    expect(screen).toMatch(/const save = savePick\([^;]*, priority\);\s*showUntilSaved\(priority, save\);/);
    expect(screen).toContain('if (priority === null && myPick) {');
  });

  it('keeps an active must pick as a coral outline, not a fill', () => {
    const pop = readFileSync(join(__dirname, '..', 'hooks/usePickPop.ts'), 'utf8');
    expect(pop).toContain("const outline = value === 'must';");
    expect(pop).toMatch(/backgroundColor: interpolateColor\([^\n]*\[t\.colors\.bg\.card, outline \? t\.colors\.bg\.card : accent\]/);
    expect(screen).toContain('active ? (isMust ? accent : t.colors.text.onLightAccent)');
  });

  it('uses the shared status label, share text, who-going title and stage fallback', () => {
    expect(screen).toContain('label={badgeStatus.label}');
    expect(screen).not.toContain("'Live now'");
    expect(screen).toContain('setShareText(');
    expect(screen).toContain('whoGoingTitle(');
    expect(screen).toContain('setDetailStageName(');
    expect(screen).not.toContain("|| 'Unknown'");
  });

  it('puts the share link in the message on Android only', () => {
    expect(screen).toContain("Platform.OS === 'ios'");
    expect(screen).toContain('nativeSharePayload(text, shareUrl');
  });

  it('toasts when a link cannot open', () => {
    expect(screen).toContain("Couldn't open that link.");
  });

  it('uses AppPressable for the reminder panel, chips and status actions', () => {
    expect(screen).not.toMatch(/<TouchableOpacity\s+style=\{(styles\.panelButton|styles\.statusAction|\[\s*styles\.reminderChip)/);
    expect(screen).toContain("canRemind ? 'notifications-outline' : 'document-text-outline'");
  });

  it('imports only declared deps and shared subpaths', () => {
    expect(screen).not.toMatch(/from '(zustand|zod|socket\.io-client)/);
  });
});
