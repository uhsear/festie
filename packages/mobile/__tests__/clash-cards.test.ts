// Guards for the mobile clash cards. Mobile vitest runs in plain node with no RN renderer, so most read the
// file directly, and the Keep test runs the list as a plain function with a small useState.
import fs from 'node:fs';
import path from 'node:path';
import { durationSpatial } from '@festie/shared/tokens';
import type { ConflictGroup } from '@festie/shared/utils';
import ClashCards from '../components/ClashCards';
import { holdGroup, returnedPick } from '../lib/settle';

const src = fs.readFileSync(path.join(__dirname, '..', 'components/ClashCards.tsx'), 'utf8');
const picks = fs.readFileSync(path.join(__dirname, '..', 'app/(tabs)/picks.tsx'), 'utf8');

const h = vi.hoisted(() => ({
  states: [] as unknown[],
  s: 0,
  haptics: [] as string[],
  reduceMotion: false,
}));

vi.mock('react', async (original) => ({
  ...(await original<object>()),
  useCallback: (fn: unknown) => fn,
  useEffect: () => {},
  useRef: (current: unknown) => ({ current }),
  useState: (initial: unknown) => {
    const i = h.s++;
    if (!(i in h.states)) h.states[i] = initial;
    return [h.states[i], (next: unknown) => void (h.states[i] = next)];
  },
}));
vi.mock('react-native', () => ({ AccessibilityInfo: {}, Platform: { OS: 'android' }, Text: 'Text', View: 'View' }));
vi.mock('react-native-reanimated', () => ({
  default: { View: 'AnimatedView' },
  FadeIn: { duration: (ms: number) => `in ${ms}` },
  LinearTransition: { springify: () => ({ mass: () => ({ stiffness: () => ({ damping: () => 'slide' }) }) }) },
}));
vi.mock('expo-router', () => ({ useLocalSearchParams: () => ({}), useRouter: () => ({}) }));
vi.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
vi.mock('@festie/shared/services', () => ({ mapErrorToUserMessage: (_: unknown, fallback: string) => fallback }));
vi.mock('@festie/shared/stores', () => ({}));
vi.mock('@festie/shared/hooks', () => ({ useClashResolver: () => ({}), useFestivalReadOnly: () => false }));
vi.mock('../components/ClashHatch', () => ({ ClashSwatch: 'ClashSwatch' }));
vi.mock('../components/ArtistName', () => ({}));
vi.mock('../components/AppPressable', () => ({ default: 'AppPressable' }));
vi.mock('../components/Button', () => ({ default: 'Button' }));
vi.mock('../hooks/useTokens', () => ({
  makeStyles: () => () => new Proxy({}, { get: (_, name) => name }),
  typeStyle: () => ({}),
  useTokens: () => ({ colors: { clash: {} } }),
  MAX_FONT_SCALE: 1,
}));
vi.mock('../hooks/useReduceMotion', () => ({ useReduceMotion: () => h.reduceMotion }));
vi.mock('../hooks/useHaptics', () => ({
  useHaptics: () => ({ success: () => h.haptics.push('success'), warning: () => h.haptics.push('warning') }),
}));
vi.mock('../hooks/useNow', () => ({ useNow: () => 0 }));
vi.mock('../lib/columns', () => ({ useColumns: () => 1 }));
vi.mock('../lib/priorityColor', () => ({ priorityColor: () => '' }));
vi.mock('../components/PriorityIcon', () => ({ default: 'PriorityIcon' }));

const clash = (...ids: string[]) =>
  ({ picks: ids.map((id) => ({ set: { id }, startMs: 0, endMs: 1 })) }) as unknown as ConflictGroup;
const idsOf = (group: ConflictGroup) => group.picks.map((p) => p.set.id).join('|');

describe('a held clash card', () => {
  it('stands in for the smaller group that a three-way Keep passes through', () => {
    const [first, three, last] = [clash('a', 'b'), clash('c', 'd', 'e'), clash('f', 'g')];
    const held = { group: three, at: 1 };
    expect(holdGroup([first, three, last], null)).toEqual([first, three, last]);
    expect(holdGroup([first, three, last], held)).toEqual([first, three, last]);
    // One of the two picks is gone: the live group is smaller and has another key.
    expect(holdGroup([first, clash('c', 'e'), last], held)).toEqual([first, three, last]);
    expect(holdGroup([first, last], held)).toEqual([first, three, last]);
    expect(holdGroup([], { group: three, at: 0 })).toEqual([three]);
  });
});

describe('Keep on a clash card', () => {
  type Card = { group: ConflictGroup; busy: boolean; solved: object | null; run: (a: () => Promise<unknown>, s?: object) => Promise<void> };
  type Node = { type?: unknown; props?: Record<string, unknown> & { children?: unknown } };

  /** The cards and the Undo bar in drawing order. */
  function draw(groups: ConflictGroup[]) {
    h.s = 0;
    const order: string[] = [];
    const cards: Card[] = [];
    const bars: Record<string, unknown>[] = [];
    const walk = (node: unknown): void => {
      if (Array.isArray(node)) return node.forEach(walk);
      const { props } = (node ?? {}) as Node;
      if (!props) return;
      if (props.style === 'undoBar') {
        order.push('bar');
        bars.push(props);
      } else if ('resolver' in props) {
        order.push(idsOf((props as unknown as Card).group));
        cards.push(props as unknown as Card);
      } else walk(props.children);
    };
    walk(ClashCards({ groups, days: [] }));
    return { order, cards, bars };
  }
  function deferred() {
    let resolve!: (v: unknown) => void;
    let reject!: (e: Error) => void;
    const promise = new Promise((res, rej) => ((resolve = res), (reject = rej)));
    return { promise, resolve, reject };
  }
  const [one, two] = [clash('a', 'b'), clash('c', 'd')];

  beforeEach(() => {
    vi.useFakeTimers();
    h.states = [];
    h.haptics = [];
    h.reduceMotion = false;
  });
  afterEach(() => vi.useRealTimers());

  it('buzzes at the press, holds the solved card, then puts the Undo bar in its slot', async () => {
    const write = deferred();
    const done = draw([one, two]).cards[0]!.run(() => write.promise, { group: one, keepId: 'a' });
    expect(h.haptics).toEqual(['success']);
    // The store has already dropped the pick.
    const during = draw([two]);
    expect(during.order).toEqual(['a|b']);
    expect(during.cards[0]).toMatchObject({ busy: true, solved: { keepId: 'a' } });
    write.resolve({ message: 'Kept A.', undo: async () => {} });
    await done;
    expect(draw([two]).order).toEqual(['bar', 'c|d']);
    expect(h.haptics).toEqual(['success']);
  });

  it('holds the last clash too, and leaves only the bar after it', async () => {
    const write = deferred();
    const done = draw([one]).cards[0]!.run(() => write.promise, { group: one, keepId: 'a' });
    expect(draw([]).order).toEqual(['a|b']);
    write.resolve({ message: 'Kept A.', undo: async () => {} });
    await done;
    expect(draw([]).order).toEqual(['bar']);
  });

  it('gives the card back and warns when the write fails', async () => {
    const write = deferred();
    const done = draw([one, two]).cards[0]!.run(() => write.promise, { group: one, keepId: 'a' });
    write.reject(new Error('refused'));
    await done;
    const after = draw([one, two]);
    expect(after.order).toEqual(['bar', 'a|b']);
    expect(after.cards[0]).toMatchObject({ busy: false, solved: null });
    expect(h.haptics).toEqual(['success', 'warning']);
  });

  it('fades the bar in, but not under reduced motion', async () => {
    await draw([one]).cards[0]!.run(async () => ({ message: 'Kept A.', undo: async () => {} }), { group: one, keepId: 'a' });
    expect(draw([]).bars[0]!.entering).toBe('in 160');
    h.reduceMotion = true;
    expect(draw([]).bars[0]!.entering).toBeUndefined();
  });
});

describe('row motion on the picks list', () => {
  it('knows an Undo from a pick made elsewhere, a bulk add and a first load', () => {
    const before = { a: 'must' as const };
    expect(returnedPick(['b'], before, { ...before, b: 'must' })).toBe('b');
    expect(returnedPick(['b'], before, { ...before, c: 'must' })).toBeNull();
    expect(returnedPick(['b'], before, { ...before, b: 'must', c: 'must' })).toBeNull();
    expect(returnedPick(['b'], null, { b: 'must' })).toBeNull();
    expect(returnedPick(['b'], { ...before, b: 'must' }, before)).toBeNull();
  });

  it('is off while scrolling: the cells hear that the move ended, and a drag ends it', () => {
    const list = picks.slice(picks.indexOf('<Animated.FlatList'), picks.indexOf('removeClippedSubviews={false}'));
    expect(list).toContain('extraData={moving}');
    expect(list).toContain('onScrollBeginDrag={settleRows}');
    expect(list).toContain('scrollEventThrottle={64}');
    expect(picks).toContain('if (!oneColumn || item.set.id !== move?.id) return card;');
  });

  it('slides the footer with the rows, and leaves the list view around it without a style that would pin it', () => {
    const slide = '{reduceMotion ? undefined : moving ? LinearTransition.duration(durationSpatial.fast) : undefined}';
    expect(picks).toContain(`itemLayoutAnimation=${slide}`);
    const footer = picks.slice(picks.indexOf('const picksFooter'), picks.indexOf('const refreshControl'));
    expect(footer).toMatch(/const picksFooter = \([\s\S]*?<Animated\.View\s+style=\{styles\.footer\}/);
    expect(footer).toContain(`layout=${slide}`);
    expect(picks).not.toContain('ListFooterComponentStyle=');
  });

  it('ends the move at least 100 ms after the slide, which starts a frame or more after the timer', () => {
    const ms = (code: RegExp) => durationSpatial[code.exec(picks)![1] as keyof typeof durationSpatial];
    const slide = ms(/itemLayoutAnimation=.*LinearTransition\.duration\(durationSpatial\.(\w+)\)/);
    expect(ms(/setTimeout\(settleRows, durationSpatial\.(\w+)\)/)).toBeGreaterThanOrEqual(slide + 100);
  });
});

describe('ClashCards (source-level guards)', () => {
  it('resolves clashes through the shared hook with Undo, Suggested and typeStyle', () => {
    expect(src).toContain('useClashResolver');
    expect(src).toContain('COPY.clash.undo');
    expect(src).toContain('COPY.clash.suggested');
    expect(src).toContain('typeStyle(');
  });

  it('keeps no transitive import and no old prompt copy', () => {
    expect(src).not.toContain('socket.io-client');
    expect(src).not.toContain("'Tap to decide'");
  });

  it('folds to the first clash still to come, and opens from the clash chip', () => {
    expect(src).toContain('groups.find((g) => g.picks.some((p) => p.endMs > now)) ?? groups[0]');
    expect(src).toContain('const shown = open ? groups : next ? [next] : [];');
    expect(src).toContain('{shown.map((group) => (');
    expect(src).toContain('{groups.length > 1 ? (');
    expect(src).toContain("open ? 'Show fewer' : `Show all ${clashChip(groups.length)}`");
    expect(src).toContain("if (show === 'clashes' && !open) setOpen(true);");
    expect(src).toContain('{clashCount(groups.length)}');
  });

  it('puts a short Keep with its full spoken label beside the details, not inside', () => {
    expect(src).toContain('label="Keep"');
    expect(src).toContain('filled={recommended}');
    expect(src).toContain("a11y={`Keep ${name} and remove the other ${otherCount === 1 ? 'pick' : `${otherCount} picks`}`}");
    expect(src).not.toContain('label={`Keep ${name}`}');
    const row = src.slice(src.indexOf('style={styles.clashActDetails}'));
    expect(row.indexOf('</AppPressable>')).toBeGreaterThan(0);
    expect(row.indexOf('</AppPressable>')).toBeLessThan(row.indexOf('label="Keep"'));
  });

  it('pauses the undo timer while Undo has focus and restarts it on blur', () => {
    expect(src).toContain('onFocus={clearTimer}');
    expect(src).toMatch(/onBlur=\{\(\) => \{\s*clearTimer\(\);\s*hideBarLater\(\);/);
  });
});

describe('ClashCards on a wide screen (source-level guards)', () => {
  it('puts the acts two to a line when two fit, so an odd act stays half width', () => {
    expect(src).toContain('const wide = useColumns(280) > 1;');
    expect(src).toContain('style={[styles.clashActList, wide && styles.clashActListWide]}');
    expect(src).toContain('style={[styles.clashActRow, wide && styles.clashActRowWide]}');
    expect(src).toMatch(/clashActRowWide: \{\s*width: '48%',\s*\}/);
  });
});
