// What the phone's choices draw once they are measured, and what a switched-off part looks like.
// Mobile vitest has no RN renderer: useState keeps its values here, so a layout event shows in the next render.
// @ts-expect-error -- @types/react-dom is not a mobile dependency; the call below is typed by usage
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactElement, ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import CrewTabBar from '../components/CrewTabBar';
import SegmentedControl from '../components/SegmentedControl';

type OnLayout = (e: { nativeEvent: { layout: { x: number; width: number } } }) => void;
interface HostProps {
  children?: ReactNode;
  style?: unknown;
  testID?: string;
  onLayout?: OnLayout;
}
const h = vi.hoisted(() => ({ kept: [] as unknown[], at: 0, layouts: {} as Record<string, OnLayout>, scrollTo: vi.fn() }));
vi.mock('react', async (original) => ({
  ...(await original<object>()),
  useState: (first: unknown) => {
    const at = h.at++;
    if (!(at in h.kept)) h.kept[at] = first;
    return [h.kept[at], (next: unknown) => (h.kept[at] = typeof next === 'function' ? next(h.kept[at]) : next)];
  },
  // A ref for a component is attached from the start, as it is when a layout event comes.
  useRef: (first: unknown) => ({ current: first ?? { scrollTo: h.scrollTo } }),
}));
const host = vi.hoisted(
  () =>
    function Host({ children, style, testID, onLayout }: HostProps) {
      const names = [style].flat(4).filter((name) => typeof name === 'string').join(' ');
      if (onLayout) h.layouts[testID ?? names] = onLayout;
      return <div className={names}>{children}</div>;
    },
);
vi.mock('react-native', () => ({ Text: host, View: host, ScrollView: host, useWindowDimensions: () => ({ width: 390 }) }));
vi.mock('react-native-reanimated', () => ({ default: { View: host }, useAnimatedStyle: () => ({}), useSharedValue: () => ({}) }));
vi.mock('../hooks/useTokens', () => ({
  MAX_FONT_SCALE: 1,
  // Each style reads as its own name.
  makeStyles: () => () => new Proxy({}, { get: (_, name) => name }),
  typeStyle: () => ({}),
  useTokens: () => ({ colors: { text: {} }, spacing: { 8: 32 } }),
}));
vi.mock('../hooks/useReduceMotion', () => ({ useReduceMotion: () => false }));
vi.mock('../hooks/useHaptics', () => ({ useHaptics: () => ({}) }));
vi.mock('../hooks/useInstantChoice', () => ({ useInstantChoice: (shown: unknown) => ({ shown }) }));
vi.mock('../lib/tabRole', () => ({ TAB_ROLE: 'button' }));
vi.mock('../components/PressableScale', () => ({ default: host }));
vi.mock('../components/AppPressable', () => ({ default: host }));
vi.mock('../components/CountBadge', () => ({ default: () => null }));
vi.mock('../components/EndFade', () => ({ default: () => null, useScrollMore: () => ({}) }));

const draw = (node: ReactElement): string => {
  h.at = 0;
  return renderToStaticMarkup(node);
};
const count = (html: string, name: string) => html.match(new RegExp(`\\b${name}\\b`, 'g'))?.length ?? 0;
const layout = (name: string, x: number, width: number) => h.layouts[name]!({ nativeEvent: { layout: { x, width } } });
beforeEach(() => {
  h.kept = [];
  h.layouts = {};
  h.scrollTo.mockClear();
});

const OPTIONS = ['going', 'maybe', 'no'].map((value) => ({ value, label: value }));
const noop = () => {};

describe('SegmentedControl wrap', () => {
  // Three words of 200 together need 8 beside each one.
  it.each([
    [224, true, 0],
    [223, true, 3],
    [223, false, 0],
  ])('room %i, wrap %s: %i loose chips', (room, wrap, chips) => {
    const control = <SegmentedControl wrap={wrap} options={OPTIONS} value="going" onChange={noop} />;
    expect(count(draw(control), 'chip')).toBe(0);
    if (wrap) {
      layout('', 0, room);
      layout('rulerWords', 0, 200);
    }
    const html = draw(control);
    expect(count(html, 'chip')).toBe(chips);
    expect(count(html, 'track')).toBe(chips ? 0 : 1);
  });
});

describe('SegmentedControl switched off', () => {
  const off = OPTIONS.map((option) => ({ ...option, disabled: true }));

  it('gives each part the disabled ground, and no line that asks for a tap', () => {
    const html = draw(<SegmentedControl options={off} value="none" onChange={noop} />);
    expect(count(html, 'edgeDisabled')).toBe(3);
    expect(count(html, 'segmentEdge')).toBe(0);
    expect(count(html, 'edgeChosenDisabled')).toBe(0);
  });

  it('marks the chosen part with a line in place of the tint, measured or not', () => {
    const control = <SegmentedControl options={off} value="maybe" onChange={noop} />;
    draw(control);
    // The parts share one style name, so this measures the last one; the first render has measured none.
    layout('segmentSlot', 0, 80);
    const html = draw(control);
    expect(count(html, 'edgeChosenDisabled')).toBe(1);
    expect(count(html, 'thumb')).toBe(0);
  });

  it('leaves a part that takes taps without the disabled ground', () => {
    expect(count(draw(<SegmentedControl options={OPTIONS} value="none" onChange={noop} />), 'edgeDisabled')).toBe(0);
  });
});

describe('CrewTabBar', () => {
  it('scrolls at once to a later tab that is open when the screen starts', () => {
    draw(<CrewTabBar activeTab="money" onTabChange={noop} />);
    layout('crew-tab-find', 0, 70);
    expect(h.scrollTo).not.toHaveBeenCalled();
    layout('crew-tab-money', 240, 80);
    expect(h.scrollTo).toHaveBeenCalledExactlyOnceWith({ x: 208, animated: false });
  });
});
