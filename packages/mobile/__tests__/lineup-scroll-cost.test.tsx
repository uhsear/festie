/**
 * What a flick through the Cards view costs, counted on React Native's own list code: rows mounted, rows
 * taken away and rows drawn again. The parts draw nothing, and this file gives them the sizes of an iPhone.
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import * as React from 'react';
import { act, createRef, type ReactElement, type ReactNode } from 'react';
// @ts-expect-error -- @types/react-dom is not a mobile dependency; the calls below are typed by usage
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FlatList } from 'react-native';
import type { GridRow } from '../components/schedule/listRow';

type Handler = (event: object) => void;
interface PartProps {
  children?: ReactNode;
  style?: unknown;
  onLayout?: Handler;
  onScroll?: Handler;
  onContentSizeChange?: (width: number, height: number) => void;
}

const h = vi.hoisted(() => ({ list: null as unknown, views: new Set<{ props: PartProps }>(), scroll: null as PartProps | null }));

vi.mock('react-native', () => ({
  View: () => null,
  get FlatList() {
    return h.list;
  },
}));
vi.mock('../hooks/useTokens', () => ({ useTokens: () => ({ spacing: { 5: 24 } }) }));
vi.mock('../components/schedule/styles', () => ({ useStyles: () => ({}) }));
vi.mock('../components/ScrollTopButton', () => ({ default: () => null }));
vi.mock('../components/SetTimesBanner', () => ({ default: () => null }));
vi.mock('../components/DiscoverRow', () => ({ default: () => null }));

class View extends React.Component<PartProps> {
  override componentDidMount() {
    h.views.add(this);
  }
  override componentWillUnmount() {
    h.views.delete(this);
  }
  override render() {
    return this.props.children ?? null;
  }
}
class ScrollView extends React.Component<PartProps> {
  static Context = React.createContext(null);
  override render() {
    h.scroll = this.props;
    return this.props.children ?? null;
  }
}

/** FlatList as the app gets it: the installed source, compiled the way Metro does it. */
function loadFlatList(): unknown {
  const here = createRequire(import.meta.url);
  const preset = createRequire(here.resolve('babel-preset-expo'));
  const babel = preset('@babel/core') as { transformFileSync: (file: string, options: object) => { code: string } };
  const flat = join(dirname(here.resolve('react-native/package.json')), 'Libraries/Lists/FlatList.js');
  const style = { create: (s: unknown) => s, compose: (a: unknown, b: unknown) => [a, b], flatten: (s: unknown) => s };
  // All three are off in the installed version.
  const flags = {
    deferFlatListFocusChangeRenderUpdate: () => false,
    fixVirtualizeListCollapseWindowSize: () => false,
    shouldUseRemoveClippedSubviewsAsDefaultOnIOS: () => false,
  };
  const fakes: [RegExp, unknown][] = [
    [/^react$/, React],
    [/^react\/jsx-(dev-)?runtime$/, here('react/jsx-runtime')],
    [/^react-native$/, { View, ScrollView, StyleSheet: style, Platform: { OS: 'ios' }, I18nManager: { getConstants: () => ({ isRTL: false }) }, RefreshControl: View, findNodeHandle: () => 1 }],
    [/react-private-interface$/, { ReactNativeFeatureFlags: flags }],
    [/ReactNativeFeatureFlags$/, flags],
    [/View\/View$/, { __esModule: true, default: View }],
    [/StyleSheet\/StyleSheet$/, { __esModule: true, default: style }],
    [/Utilities\/Platform$/, { __esModule: true, default: { OS: 'ios' } }],
  ];
  const cache = new Map<string, { exports: unknown }>();
  const load = (file: string): unknown => {
    const known = cache.get(file);
    if (known) return known.exports;
    const from = createRequire(file);
    if (!/[\\/](virtualized-lists|react-native)[\\/]/.test(file)) return from(file);
    const module = { exports: {} as unknown };
    cache.set(file, module);
    const { code } = babel.transformFileSync(file, { babelrc: false, configFile: false, presets: [preset.resolve('@react-native/babel-preset')] });
    const need = (id: string) => {
      const fake = fakes.find(([name]) => name.test(id));
      return fake ? fake[1] : load(from.resolve(id));
    };
    // The list reads __DEV__ for its warnings only.
    new Function('module', 'exports', 'require', '__DEV__', code)(module, module.exports, need, false);
    return module.exports;
  };
  return (load(flat) as { default: unknown }).default;
}
h.list = loadFlatList();
const { default: ScheduleCardsView } = await import('../components/schedule/ScheduleCardsView');

// Measured on a 430 x 932 iPhone: the list viewport, a card with its separator, a group title, the controls.
const VIEWPORT = 591;
const CARD = 95;
const TITLE = 52;
const CONTROLS = 60;

/** A day like the longest of a big festival: 48 sets under a title for each hour. */
const DAY = Array.from({ length: 56 }, (_, i): GridRow =>
  i % 7 === 0
    ? { kind: 'groupHeader', key: `group-${i}`, label: `Hour ${i}` }
    : { kind: 'set', key: `set-${i}`, set: { id: `set-${i}` } as never },
);
const heightOf = (row: GridRow) => (row.kind === 'set' ? CARD : TITLE);
const top = new Map<string, number>();
const CONTENT = DAY.reduce((y, row) => (top.set(row.key, y), y + heightOf(row)), CONTROLS);

const count = { mounted: 0, removed: 0, drawn: 0, asked: 0, commits: [] as number[] };
const onList = new Set<string>();
class Card extends React.PureComponent<{ row: GridRow }> {
  override componentDidMount() {
    count.mounted += 1;
    onList.add(this.props.row.key);
  }
  override componentWillUnmount() {
    count.removed += 1;
    onList.delete(this.props.row.key);
  }
  override render() {
    count.drawn += 1;
    return null;
  }
}
const renderRow = ({ item }: { item: GridRow }) => {
  count.asked += 1;
  return <Card row={item} />;
};
const separator = () => <></>;
const still = {
  cardsEmpty: undefined,
  cardsSeparator: separator,
  controls: <View />,
  genreFilterActive: false,
  hPad: 16,
  handleCardsScroll: () => {},
  hideScrollTop: () => {},
  keyExtractor: (row: GridRow) => row.key,
  listBottomPad: 24,
  listRef: createRef<FlatList<GridRow>>(),
  otherDayMatches: <View />,
  phase: null,
  refreshControl: <View />,
  renderRow: renderRow as never,
  rows: DAY,
  scheduleViewportBottomInset: 0,
  scrollCardsToTop: () => {},
  searchQuery: '',
  stageFilterActive: false,
};

/** The parts make no element, so React needs no more of a page than this. */
function emptyPage() {
  const nothing = () => {};
  const ownerDocument = { nodeType: 9, addEventListener: nothing };
  return { nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument, addEventListener: nothing, appendChild: nothing, insertBefore: nothing, removeChild: nothing };
}

let root: { render: (node: ReactNode) => void; unmount: () => void };
let y = 0;
let clock = 0;

/** Tells the list the sizes that a screen would report for the rows it has now. */
function layOut() {
  const size = { width: 398, height: VIEWPORT };
  h.scroll?.onLayout?.({ nativeEvent: { layout: { x: 0, y: 0, ...size } } });
  for (const { props } of [...h.views]) {
    const row = [props.children].flat().map((child) => (child as ReactElement<{ row?: GridRow }> | null)?.props?.row).find(Boolean);
    if (row) props.onLayout?.({ nativeEvent: { layout: { x: 0, y: CONTROLS + top.get(row.key)!, width: 398, height: heightOf(row) } } });
  }
  h.scroll?.onContentSizeChange?.(398, CONTENT);
}
/** One frame of 16 ms at a new place. */
function frame(to: number) {
  const before = count.mounted + count.removed;
  y = Math.max(0, Math.min(CONTENT - VIEWPORT, to));
  clock += 16;
  act(() => {
    h.scroll?.onScroll?.({
      timeStamp: clock,
      nativeEvent: { contentOffset: { x: 0, y }, contentSize: { width: 398, height: CONTENT }, layoutMeasurement: { width: 398, height: VIEWPORT }, zoomScale: 1 },
    });
    vi.advanceTimersByTime(16);
  });
  act(layOut);
  count.commits.push(count.mounted + count.removed - before);
}
/** A flick that starts at `speed` points a millisecond and slows down like a UIScrollView. */
function flick(speed: number) {
  for (let v = speed; Math.abs(v) > 0.05; v *= 0.998 ** 16) frame(y + v * 16);
}
const rest = () => {
  for (let i = 0; i < 60; i++) frame(y);
};
const draw = (props: { showScrollTop: boolean }) => act(() => root.render(<ScheduleCardsView {...still} {...props} />));
const reset = () => Object.assign(count, { mounted: 0, removed: 0, drawn: 0, asked: 0, commits: [] });

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('window', { HTMLIFrameElement: class {} });
  y = 0;
  clock = 0;
  root = createRoot(emptyPage());
  reset();
  draw({ showScrollTop: false });
  act(layOut);
});
afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('a flick through a whole day in Cards', () => {
  it('opens with the first cards only, then adds the rest of the day at rest', () => {
    // The first 8, and the first batch of 8 that the sizes let in.
    expect(count.mounted).toBe(16);
    rest();
    expect(count.mounted).toBe(DAY.length);
  });

  it('mounts and removes no row, down and back up', () => {
    rest();
    reset();
    for (const speed of [6, 6, 6, -6, -6, -6]) flick(speed);
    expect(y).toBe(0);
    expect(count).toMatchObject({ mounted: 0, removed: 0, drawn: 0 });
  });

  it('keeps every row on screen mounted in a flick right after the day opens', () => {
    for (let v = 6; v > 0.05; v *= 0.998 ** 16) {
      frame(y + v * 16);
      const seen = DAY.filter((row) => CONTROLS + top.get(row.key)! + heightOf(row) > y && CONTROLS + top.get(row.key)! < y + VIEWPORT);
      expect(seen.filter((row) => !onList.has(row.key))).toEqual([]);
    }
    expect(Math.max(...count.commits)).toBeLessThanOrEqual(8);
  });

  it('asks for no row again when the line under the header or the top button comes and goes', () => {
    rest();
    reset();
    frame(40);
    frame(0);
    draw({ showScrollTop: true });
    draw({ showScrollTop: false });
    expect(count.asked).toBe(0);
  });
});
