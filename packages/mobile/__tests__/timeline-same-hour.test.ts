// A day change keeps the hour, also when the new day's controls are not as high as the old day's (the clash chip).
// Mobile vitest has no RN renderer, so the hook runs as a plain function with small state, refs and effects.
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Effect = { deps: unknown[]; run: () => void };
const h = vi.hoisted(() => ({
  states: [] as unknown[],
  refs: [] as { current: unknown }[],
  deps: [] as unknown[][],
  queue: [] as (() => void)[],
  s: 0,
  r: 0,
  e: 0,
}));

vi.mock('react', async (original) => ({
  ...(await original<object>()),
  useCallback: (fn: unknown) => fn,
  useRef: (initial: unknown) => (h.refs[h.r++] ??= { current: initial }),
  useState: (initial: unknown) => {
    const i = h.s++;
    if (!(i in h.states)) h.states[i] = initial;
    return [h.states[i], (next: unknown) => void (h.states[i] = next)];
  },
  useEffect: (run: Effect['run'], deps: Effect['deps']) => {
    const i = h.e++;
    const last = h.deps[i];
    h.deps[i] = deps;
    // Functions are new on every render here, as useCallback is a pass-through.
    if (!last || deps.some((d, n) => typeof d !== 'function' && d !== last[n])) h.queue.push(run);
  },
}));
vi.mock('react-native', () => ({ Animated: {}, View: 'View', Text: 'Text' }));
vi.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
vi.mock('@festie/shared/stores', () => ({}));
vi.mock('@festie/shared/hooks', () => ({}));
vi.mock('../hooks/useTokens', () => ({ MAX_FONT_SCALE: 1.4, makeStyles: () => () => ({}) }));
vi.mock('../hooks/useNow', () => ({}));
vi.mock('../hooks/useNowIndicator', () => ({ useNowIndicator: () => ({ nowIndicator: null, scrollToNow: () => {} }) }));
vi.mock('../hooks/useReduceMotion', () => ({}));
vi.mock('../hooks/useQuickPick', () => ({}));
vi.mock('../lib/conceptIcons', () => ({}));
vi.mock('../lib/prioritySymbol', () => ({}));
vi.mock('../lib/tabRole', () => ({}));
vi.mock('../components/AppPressable', () => ({ default: 'AppPressable' }));
vi.mock('../components/ClashHatch', () => ({ default: 'ClashHatch' }));
vi.mock('../components/ClashChip', () => ({ default: 'ClashChip' }));

// Called outside a component, so under a name without `use`.
const { useTimelineScroll: timelineScroll } = await import('../components/TimelineView');

const PX_PER_MIN = 22 / 15;
const ROWS_H = 10;
const scrollTo = vi.fn();
const controls = { offsetHeight: 0 };

/** One render and its effects. `controlsH` is the height that the last layout event reported. */
function render(dayDate: string, minMin: number, controlsH: number) {
  Object.assign(h, { s: 0, r: 0, e: 0, queue: [] });
  const bounds = (boundsOf[dayDate] ??= { minMin, maxMin: minMin + 600, totalSlots: 40 });
  const out = timelineScroll({
    timeBounds: bounds,
    dayDate,
    scrollRef: { current: { scrollTo } } as never,
    controlsRef: { current: controls } as never,
    controlsH,
    viewportH: 600,
    autoScroll: true,
    filtersOpenedByHand: false,
  });
  h.queue.forEach((run) => run());
  return out;
}
let boundsOf: Record<string, { minMin: number; maxMin: number; totalSlots: number }> = {};

beforeEach(() => {
  Object.assign(h, { states: [], refs: [], deps: [] });
  boundsOf = {};
  scrollTo.mockClear();
});

describe('the hour a day change keeps', () => {
  it.each([
    ['lower', 46, 14],
    ['higher', 14, 46],
    ['equal', 46, 46],
  ])('lands on the same hour when the new controls are %s', (_name, before, after) => {
    controls.offsetHeight = before;
    render('fri', 14 * 60, before).onRowsHeight(ROWS_H);
    // 20:00 on Friday, whose grid starts at 14:00.
    const y = before + ROWS_H + 6 * 60 * PX_PER_MIN;
    render('fri', 14 * 60, before).onScroll({ nativeEvent: { contentOffset: { y } } } as never);

    // Saturday starts at 15:00. Its rows report before the controls' new height reaches the hook.
    controls.offsetHeight = after;
    render('sat', 15 * 60, before).onRowsHeight(ROWS_H);
    render('sat', 15 * 60, after);
    expect(scrollTo.mock.lastCall![0].y).toBeCloseTo(after + ROWS_H + 5 * 60 * PX_PER_MIN);

    // Later changes of the controls (a filter panel, a chip) never move the page.
    const calls = scrollTo.mock.calls.length;
    render('sat', 15 * 60, after + 100);
    expect(scrollTo).toHaveBeenCalledTimes(calls);
  });
});
