import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeEach, vi } from 'vitest';
import { COPY } from '@festie/shared/constants';

// Mobile tests run in plain node with no RN renderer, so the scroll hook runs as a plain function with small
// state, refs and effects. Here every render runs every effect again, after its cleanup.
const h = vi.hoisted(() => ({
  states: [] as unknown[],
  refs: [] as { current: unknown }[],
  cleanups: [] as (() => void)[],
  queue: [] as (() => void | (() => void))[],
  s: 0,
  r: 0,
  now: 50 as number | null,
  scrollToNow: vi.fn(),
  window: { width: 430, fontScale: 1 },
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
  useEffect: (run: () => void) => h.queue.push(run),
  useMemo: (make: () => unknown) => make(),
}));
vi.mock('react-native', () => ({
  Animated: { Value: class {}, View: 'Animated.View' },
  View: 'View',
  Text: 'Text',
  useWindowDimensions: () => h.window,
}));
vi.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
vi.mock('@festie/shared/stores', () => ({}));
vi.mock('@festie/shared/hooks', () => ({}));
vi.mock('../hooks/useTokens', () => ({
  MAX_FONT_SCALE: 1.4,
  makeStyles: () => () => ({}),
  useTokens: () => ({ spacing: { 2: 8, 3: 12 }, colors: { text: { muted: '#999999' }, live: { fill: '#ff5e4d' } } }),
  useLargeText: () => h.window.fontScale >= 1.3,
}));
vi.mock('../hooks/useNow', () => ({}));
vi.mock('../hooks/useNowIndicator', () => ({
  useNowIndicator: () => ({ nowIndicator: h.now, scrollToNow: h.scrollToNow }),
}));
vi.mock('../hooks/useReduceMotion', () => ({ useReduceMotion: () => false }));
vi.mock('../hooks/useQuickPick', () => ({}));
vi.mock('../lib/conceptIcons', () => ({}));
vi.mock('./PriorityIcon', () => ({ default: 'PriorityIcon' }));
vi.mock('../lib/tabRole', () => ({ TAB_ROLE: 'tab' }));
vi.mock('./AppPressable', () => ({ default: 'AppPressable' }));
vi.mock('./ClashHatch', () => ({ default: 'ClashHatch' }));
vi.mock('./ClashChip', () => ({ default: 'ClashChip' }));

const {
  blockExtras,
  blockShowsTime, blockTitleLines,
  carouselPlace,
  hidesUntilPlaced,
  nowLineInView,
  restingStage,
  stageRestOffsets,
  TimelineStageStrip,
  useTimelineColumns: timelineColumns,
  useTimelineScroll: timelineScroll,
} = await import('./TimelineView');

// Source-level guards.
const read = (f: string) => readFileSync(join(__dirname, f), 'utf8');

const BOUNDS = { minMin: 840, maxMin: 1440, totalSlots: 40 };
const CONTROLS_H = 100;
let frames: Map<number, () => void>;
const nextFrame = () => {
  const due = [...frames.values()];
  frames.clear();
  due.forEach((run) => run());
};

function render(options: { autoScroll?: boolean; filtersOpenedByHand?: boolean } = {}) {
  Object.assign(h, { s: 0, r: 0, queue: [] });
  const out = timelineScroll({
    timeBounds: BOUNDS,
    dayDate: 'fri',
    scrollRef: { current: { scrollTo: () => {} } } as never,
    controlsRef: { current: { offsetHeight: CONTROLS_H } } as never,
    controlsH: CONTROLS_H,
    viewportH: 344,
    autoScroll: true,
    filtersOpenedByHand: false,
    ...options,
  });
  h.cleanups.forEach((run) => run());
  h.cleanups = h.queue.map((run) => run()).filter((stop) => typeof stop === 'function');
  return out;
}

beforeEach(() => {
  Object.assign(h, { states: [], refs: [], cleanups: [], now: 50 });
  h.scrollToNow.mockClear();
  frames = new Map();
  let id = 0;
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => {
    frames.set(++id, run);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (gone: number) => frames.delete(gone));
});
afterAll(() => vi.unstubAllGlobals());

describe('the first jump to NOW is not seen', () => {
  it.each([
    ['on the live day', 50, true, null, true],
    ['on another day', null, true, null, false],
    ['while search is open', 50, false, null, false],
    ['after a touch', 50, true, 'touched', false],
    ['after the time limit', 50, true, 'late', false],
    ['after the jump', 50, true, 'placed', false],
  ] as const)('%s', (_name, now, autoScroll, reveal, hidden) => {
    expect(hidesUntilPlaced(now, autoScroll, reveal)).toBe(hidden);
  });

  it('jumps without an animation, and shows the page a frame later', () => {
    expect(render().hidden).toBe(true);
    render().onRowsHeight(0);
    render();
    nextFrame();
    expect(h.scrollToNow.mock.calls).toEqual([[false]]);
    expect(h.states).not.toContain('placed');
    nextFrame();
    expect(render().hidden).toBe(false);
  });

  it('shows the page, without a jump, when NOW is on the screen already', () => {
    h.now = 0;
    render().onRowsHeight(0);
    render().onScroll({ nativeEvent: { contentOffset: { y: CONTROLS_H } } } as never);
    render();
    nextFrame();
    nextFrame();
    expect(render().hidden).toBe(false);
    expect(h.scrollToNow).not.toHaveBeenCalled();
  });

  it('animates a jump that comes after the time limit, because the page is on show by then', () => {
    render().showLate();
    render().onRowsHeight(0);
    expect(render().hidden).toBe(false);
    nextFrame();
    expect(h.scrollToNow.mock.calls).toEqual([[true]]);
  });

  it('never jumps after a touch on the hidden page', () => {
    render().onTouchStart();
    render().onRowsHeight(0);
    expect(render().hidden).toBe(false);
    nextFrame();
    expect(h.scrollToNow).not.toHaveBeenCalled();
  });

  it('stays on show once it was, also when NOW reaches the day or search closes', () => {
    render({ autoScroll: false });
    expect(render().hidden).toBe(false);
  });

  it('does not wait on filters that the person opened', () => {
    expect(render({ filtersOpenedByHand: true }).hidden).toBe(false);
  });
});

describe('the Now button', () => {
  it.each([
    ['above the visible part', 99, false],
    ['on its first point', 100, true],
    ['on its last point', 400, true],
    ['below it', 401, false],
  ])('knows the NOW line %s', (_name, nowY, inView) => {
    expect(nowLineInView(nowY, 100, 300)).toBe(inView);
  });

  it('follows the page scroll', () => {
    render().onRowsHeight(0);
    const at = (y: number) => {
      render().onScroll({ nativeEvent: { contentOffset: { y } } } as never);
      return render().nowInView;
    };
    // NOW is halfway down 40 rows of 22 pt, and the strip takes 44 of the 344 pt.
    expect(at(0)).toBe(false);
    expect(at(CONTROLS_H + 440)).toBe(true);
    expect(at(CONTROLS_H + 441)).toBe(false);
  });
});

describe('the phone carousel', () => {
  // 360 pt columns, 8 pt apart, in a carousel that can scroll 709 pt.
  const offsets = stageRestOffsets(3, 368, 709);

  // The list starts after the 12 pt margin and the hours, and runs to the right screen edge.
  it.each([
    [430, 1, 48, 334],
    [390, 1, 48, 294],
    [320, 1, 48, 224],
    [320, 1.4, 56, 216],
  ])('shows the next stage, not a second hour column, at %s pt and text scale %s', (width, fontScale, gutterW, columnWidth) => {
    h.window = { width, fontScale };
    h.s = 0;
    const columns = timelineColumns(3);
    expect(columns).toMatchObject({ wide: false, gutterW, columnWidth, pageStride: columnWidth + 8 });
    const list = width - 12 - gutterW;
    expect(list - columns.pageStride).toBe(28);
    // The list ends 12 pt after the last column, so its dot, its snap point and the end of the scroll agree.
    expect(columns.restOffsets).toEqual([0, columns.pageStride, 2 * columns.pageStride + columnWidth + 12 - list]);
  });

  it('gives one stage the whole width, and draws the hours once at every width', () => {
    h.window = { width: 390, fontScale: 1 };
    h.s = 0;
    expect(timelineColumns(1)).toMatchObject({ columnWidth: 390 - 24 - 48, restOffsets: [0] });
    const src = read('TimelineView.tsx');
    expect(src.match(/<HourLines timeBounds=\{timeBounds\} gutterW=\{gutterW\} \/>/g)).toHaveLength(1);
    expect(src).toMatch(/onRowsHeight\(e\.nativeEvent\.layout\.y\)\}\s*>\s*<View style=\{\[styles\.sharedGutter,/);
    // The list has no left padding, so a column's place in it is its snap point.
    expect(src).toContain('offset: index * pageStride,');
    expect(src).toMatch(/\n {2}carousel: \{\s*paddingRight: t\.spacing\[3\],\s*gap: t\.spacing\[2\],\s*\}/);
  });

  it('rests the last stage where the content ends', () => {
    expect(offsets).toEqual([0, 368, 709]);
    // One stage is narrower than the screen.
    expect(stageRestOffsets(1, 368, -27)).toEqual([0]);
  });

  it('names a stage only at rest, so a swipe changes the page once', () => {
    const passed = [0, 12, 184, 300, 360, 367.6].map((x) => restingStage(offsets, x));
    expect(passed).toEqual([0, -1, -1, -1, -1, 1]);
    expect(restingStage(offsets, 709.3)).toBe(2);
  });

  it.each([
    ['a wide window that turns narrow starts at the first stage', { wasWide: true, wide: false, page: 2, lastPage: 2 }, 0, 0],
    ['a narrow window that turns wide keeps its page', { wasWide: false, wide: true, page: 1, lastPage: 1 }, 1, 368],
    ['a filter that shrinks the list goes to the last page left', { wasWide: false, wide: false, page: 5, lastPage: 2 }, 2, 709],
    ['a narrow window keeps its stage', { wasWide: false, wide: false, page: 1, lastPage: 2 }, 1, 368],
    ['a wide window that stays wide keeps its page', { wasWide: true, wide: true, page: 1, lastPage: 3 }, 1, 368],
    ['a wide filter that shrinks the list goes to the last page left', { wasWide: true, wide: true, page: 3, lastPage: 2 }, 2, 736],
  ])('%s', (_name, change, page, offset) => {
    expect(carouselPlace({ ...change, pageStride: 368, restOffsets: offsets })).toEqual({ page, offset });
  });

  it('moves the page, the stage names and the list together to that place', () => {
    const src = read('TimelineView.tsx');
    expect(src).toMatch(
      /\}\);\s*wasWideRef\.current = wide;\s*setActivePage\(page\);\s*scrollX\.setValue\(offset\);\s*carouselRef\.current\?\.scrollToOffset\(\{ offset, animated: false \}\);/,
    );
  });

  it('leaves the page to the scroll after a dot tap, except where no scroll is seen', () => {
    const src = read('TimelineView.tsx');
    expect(src).toContain('if (wide || reduceMotion) setActivePage(');
    expect(src).toContain('snapToOffsets={wide ? undefined : restOffsets}');
    expect(src).toContain('const StageColumn = memo(function StageColumn(');
    expect(src).toContain('sets={setsByStage.get(item.id) ?? NO_SETS}');
  });
});

describe('the stage dots', () => {
  const stage = (name: string) => ({ id: name, name });

  /** Whether the word "Stages" shows while the carousel rests on each stage in turn. */
  const headingPerPage = (names: string[], width: number) =>
    names.map((_, activePage) => {
      Object.assign(h, { s: 0, states: [], window: { width, fontScale: 1 } });
      const strip = TimelineStageStrip({
        columns: { wide: false, visible: 1 },
        visibleStages: names.map(stage),
        timedSets: [],
        timeBounds: null,
        nowIndicator: null,
        activePage,
        getStageColor: () => '#ff3366',
      } as never);
      const shows = (node: unknown): boolean =>
        Array.isArray(node)
          ? node.some(shows)
          : node === COPY.grid.stagesLabel || shows((node as { props?: { children?: unknown } } | null)?.props?.children ?? []);
      return shows(strip);
    });

  it.each([
    ['with a long name', ['Main', 'Forbidden Garden Stage', 'Temple'], 375],
    ['with short names that leave room', ['Main', 'Temple'], 375],
    ['on the widest phone', ['Main', 'Temple', 'Main 2'], 430],
  ])('never put the word "Stages" beside the stage name, %s', (_name, names, width) => {
    expect(headingPerPage(names, width)).toEqual(names.map(() => false));
  });
});

describe('the extras of a set block', () => {
  // A 45, 60, 75 and 90 minute set is 62, 84, 106 and 128 pt tall.
  it.each([
    ['android', 1, 62, true, false, true],
    ['android', 1, 84, true, true, true],
    ['android', 1.3, 84, true, true, false],
    ['android', 2, 84, true, false, true],
    ['android', 2, 84, false, false, true],
    // Three 32 pt lines need 106 pt: 70 minutes is too short, 75 is not, and the count then needs a longer set.
    ['android', 2, 98, true, false, true],
    ['android', 2, 106, true, true, false],
    ['android', 2, 128, true, true, true],
    // iOS caps the line height too: three 22.4 pt lines fit in 84 pt at every larger text size.
    ['ios', 3, 84, true, true, false],
    ['ios', 3, 106, true, true, false],
  ])('%s at text scale %f, %i pt tall, clash %s: clash line %s, crew count %s', (os, scale, height, clashes, clashLine, crewCount) => {
    expect(blockExtras(height, clashes, scale, os)).toEqual({ clashLine, crewCount });
  });

  // Name lines without a clash, then with one, for 45, 60, 75 and 90 minutes.
  it.each([
    ['android', 1, [2, 3, 3, 3], [2, 2, 3, 3]],
    ['android', 1.3, [1, 2, 3, 3], [1, 1, 2, 3]],
    ['android', 2, [1, 1, 2, 2], [1, 1, 1, 1]],
    ['ios', 1, [2, 3, 3, 3], [2, 2, 3, 3]],
    ['ios', 1.3, [1, 2, 3, 3], [1, 1, 2, 3]],
    ['ios', 2, [1, 2, 3, 3], [1, 1, 2, 3]],
  ])('%s at text scale %f: the name leaves the time and the clash line whole', (os, scale, plain, clashed) => {
    const lines = (clashes: boolean) =>
      [62, 84, 106, 128].map((height) => blockTitleLines(height, true, blockExtras(height, clashes, scale, os).clashLine, scale, os));
    expect(lines(false)).toEqual(plain);
    expect(lines(true)).toEqual(clashed);
  });

  // A 30, 35, 40 and 45 minute set is 40, 47, 54 and 62 pt tall.
  it.each([
    ['ios', 1, 40, true],
    ['ios', 1.15, 40, true],
    ['ios', 1.3, 40, false],
    ['ios', 2, 40, false],
    ['ios', 2, 47, true],
    ['ios', 2, 62, true],
    ['ios', 1, 28, false],
    ['android', 1, 40, true],
    ['android', 1.3, 40, false],
    // Android caps the letters at 1.4, not the line height.
    ['android', 2, 47, false],
    ['android', 2, 54, false],
    ['android', 2, 62, true],
  ])('%s at text scale %f, a block of %i pt shows its time: %s', (os, scale, height, shows) => {
    expect(blockShowsTime(height, scale, os)).toBe(shows);
  });

  it('decides what the block draws', () => {
    expect(read('TimelineView.tsx')).toContain('const showTime = blockShowsTime(height, fontScale, Platform.OS);');
    const src = read('TimelineView.tsx');
    expect(src).toContain('blockExtras(height, !!mark, fontScale, Platform.OS)');
    expect(src).toContain('numberOfLines={blockTitleLines(height, showTime, extras.clashLine, fontScale, Platform.OS)}');
    expect(src).toContain('{mark && extras.clashLine ? (');
    expect(src).toContain('{crew > 0 && extras.crewCount ? (');
  });
});

describe('mobile TimelineView', () => {
  const src = read('TimelineView.tsx');
  it('wires hold-to-pick, end times, clash hatch and chip', () => {
    expect(src).toContain('holdToPick(');
    expect(src).toContain('{formatSetTimeRange(s)}');
    expect(src).toContain('ClashHatch');
    expect(src).toContain('ClashChip');
  });
  it('drops onPickChange and coral clash styling', () => {
    expect(src).not.toContain('onPickChange');
    expect(src).not.toMatch(/mark &&[^\n]*accent\.coral/);
  });
  it('does not pass conflictIds to TimelineView', () => {
    const host = read('schedule/ScheduleTimelineView.tsx');
    const start = host.indexOf('<TimelineView');
    expect(start).toBeGreaterThan(-1);
    const call = host.slice(start, host.indexOf('/>', start));
    expect(call).not.toContain('conflictIds=');
  });
});
