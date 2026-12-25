import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { colors } from '@festie/shared/tokens';
import type { OngoingCard } from '@festie/shared/utils';
import { read } from '../__tests__/read-source';

type Layout = (props: OngoingCard & { endsAt?: string | null }, env: object) => unknown;
const made = vi.hoisted(() => ({ activity: null as unknown, widget: null as unknown, first: null as unknown }));

vi.mock('@expo/ui/swift-ui', () => ({ HStack: 'HStack', Image: 'Image', RoundedRectangle: 'RoundedRectangle', Text: 'Text', VStack: 'VStack' }));
vi.mock('@expo/ui/swift-ui/modifiers', () =>
  Object.fromEntries(
    ['accessibilityElement', 'accessibilityHidden', 'accessibilityLabel', 'activityBackgroundTint', 'containerBackground', 'fixedSize', 'font',
      'foregroundStyle', 'frame', 'layoutPriority', 'lineLimit', 'minimumScaleFactor', 'monospacedDigit', 'multilineTextAlignment', 'opacity', 'padding',
      'preferredColorScheme',
    ].map((name) => [name, (value: unknown) => ({ name, value })]),
  ),
);
vi.mock('expo-widgets', () => ({
  createLiveActivity: (_name: string, layout: unknown) => { made.activity = layout; },
  createWidget: (_name: string, layout: unknown, first: unknown) => { made.widget = layout; made.first = first; },
}));
await import('./NowNextActivity.ios');

describe('Now & Next widget source (DP-69)', () => {
  const src = read('widgets/NowNextActivity.ios.tsx');
  const hexes = [...src.matchAll(/#[0-9a-fA-F]{6}\b/g)].map((m) => m[0].toLowerCase());

  it('mirrors only the live token, one copy per isolated widget function', () => {
    expect(new Set(hexes)).toEqual(new Set([colors.live.text.toLowerCase()]));
    expect(hexes).toHaveLength(2);
  });
  it('shows the live state with a shape and a word, not colour alone', () => {
    expect(src).toContain('circle.fill');
    expect(src).toContain('Now');
  });
  it('uses native timers with tabular digits for the countdown', () => {
    expect(src).toContain('dateStyle="timer"');
    expect(src).toContain('monospacedDigit()');
  });
  it('strips the "starting now" suffix from the set name in both layouts', () => {
    expect(src.match(/const startingNow = ', starting now'/g)).toHaveLength(2);
  });
});

type Part = { type: string; props: Record<string, unknown> & { modifiers?: { name: string; value: unknown }[] } };
/** Every part of a layout, outermost first. */
const parts = (node: unknown): Part[] => {
  if (Array.isArray(node)) return node.flatMap(parts);
  if (!node || typeof node !== 'object') return [];
  const part = node as Part;
  return part.props ? [part, ...parts(part.props.children)] : Object.values(node).flatMap(parts);
};
/** The words of a layout in order, with <timer> for a running clock. */
const words = (node: unknown) =>
  parts(node).filter((p) => p.type === 'Text').map((p) => (p.props.date ? '<timer>' : [p.props.children].flat().join('')));
const modifier = (node: unknown, name: string) =>
  parts(node).flatMap((p) => (p.props.modifiers ?? []).filter((m) => m.name === name).map((m) => m.value));

describe('Now & Next layouts', () => {
  const NOW = Date.UTC(2027, 0, 23, 18, 50, 52);
  const inMs = (ms: number) => new Date(NOW + ms).toISOString();
  const none = { kind: 'none' as const, name: 'Nothing else picked', stage: '', stageColor: '', time: '', note: 'Pick a set in the lineup' };
  const next = { kind: 'next' as const, name: 'Mau P', stage: 'Kinetic Field', stageColor: 'tomato', time: '7:15 PM', note: '', endsAt: inMs(1_448_000) };
  const now = { ...next, kind: 'now' as const, name: 'Nala', stage: 'Neon Garden', time: 'until 3:30 PM' };
  const activity = (props: OngoingCard) => (made.activity as Layout)(props, {}) as Record<string, unknown>;
  const widget = (props: OngoingCard, widgetFamily: string) => (made.widget as Layout)(props, { widgetFamily });

  beforeEach(() => { vi.useFakeTimers({ now: NOW }); });
  afterEach(() => { vi.useRealTimers(); });

  it('draws the bar in the stage colour and the timer on every surface', () => {
    const bars = (node: unknown) => parts(node).filter((p) => p.type === 'RoundedRectangle').flatMap((p) => modifier(p, 'foregroundStyle'));
    const layout = activity(next);
    const { compactLeading: _lead, minimal: _min, ...open } = layout;
    for (const [name, node] of Object.entries({ banner: layout.banner, open, small: widget(next, 'systemSmall'), medium: widget(next, 'systemMedium') })) {
      expect(bars(node).length, name).toBeGreaterThan(0);
      expect(new Set(bars(node)), name).toEqual(new Set(['tomato']));
    }
    expect(words(layout.expandedTrailing)).toEqual(['<timer>']);
  });
  it('says what the number means, then the set, the stage and the time once', () => {
    expect(words(activity(next).banner)).toEqual(['Next, starts in', '<timer>', 'Mau P', 'Kinetic Field', ', 7:15 PM']);
    expect(words(widget(next, 'systemMedium'))).toEqual(['Next, starts in', '<timer>', 'Mau P', 'Kinetic Field', ', 7:15 PM']);
    expect(words(widget(next, 'systemSmall'))).toEqual(['Next, starts in', '<timer>', 'Mau P', 'Kinetic Field', '7:15 PM']);
  });

  it('shows the set that plays without a timer in the card', () => {
    expect(words(activity(now).banner)).toEqual(['Now', 'Nala', 'Neon Garden', ', until 3:30 PM']);
    expect(words(widget(now, 'systemSmall'))).toEqual(['Now', 'Nala', 'Neon Garden', 'until 3:30 PM']);
  });

  it('marks the set that plays with one green dot on every surface, and never the next one', () => {
    const dots = (node: unknown) => parts(node).filter((p) => p.type === 'Image').map((p) => [p.props.systemName, p.props.color]);
    for (const surface of [
      (card: OngoingCard) => activity(card).banner,
      (card: OngoingCard) => activity(card).expandedLeading,
      (card: OngoingCard) => widget(card, 'systemSmall'),
      (card: OngoingCard) => widget(card, 'systemMedium'),
    ]) {
      expect(dots(surface(now))).toEqual([['circle.fill', colors.live.text]]);
      expect(dots(surface(next))).toEqual([]);
    }
  });

  it.each([45_000, -300_000])('stops the timer and says "starting now" from the last minute on (%i ms)', (ms) => {
    const soon = { ...next, endsAt: inMs(ms) };
    expect(words(activity(soon).banner)).toEqual(['Next, starting now', 'Mau P', 'Kinetic Field', ', 7:15 PM']);
    expect(words(widget(soon, 'systemMedium'))).toEqual(['Next, starting now', 'Mau P', 'Kinetic Field', ', 7:15 PM']);
    expect(words(widget(soon, 'systemSmall'))).toEqual(['Next, starting now', 'Mau P', 'Kinetic Field', '7:15 PM']);
    expect(words(activity(soon).compactTrailing)).toEqual(['7:15 PM']);
  });

  it('shows the message alone when no set is left', () => {
    for (const layout of [activity(none).banner, widget(none, 'systemSmall'), widget(none, 'systemMedium')]) {
      expect(words(layout)).toEqual(['Nothing else picked', 'Pick a set in the lineup']);
      expect(parts(layout).some((p) => p.type === 'RoundedRectangle')).toBe(false);
    }
    expect(words(widget(made.first as OngoingCard, 'systemSmall'))).toEqual(['Open the app to plan your sets']);
  });

  it('keeps the meeting point on the wide surfaces', () => {
    const meet = { ...next, note: 'Meet: Tower' };
    expect(words(activity(meet).banner).at(-1)).toBe('Meet: Tower');
    expect(words(widget(meet, 'systemMedium')).at(-1)).toBe('Meet: Tower');
    expect(words(widget(meet, 'systemSmall'))).not.toContain('Meet: Tower');
  });

  it('never cuts the time of a set with a long stage name', () => {
    const long = { ...next, stage: 'S'.repeat(90) };
    for (const layout of [activity(long).banner, activity(long).expandedBottom, widget(long, 'systemMedium')]) {
      const last = parts(layout).filter((p) => p.type === 'Text').at(-1)!;
      expect(last.props.children).toBe(', 7:15 PM');
      expect(modifier(last, 'layoutPriority')).toEqual([1]);
    }
  });

  it('lets a long time shrink on one line in the island and on the tiles', () => {
    const far = { ...next, endsAt: inMs(38_730_000) };
    const lastMinute = { ...next, time: '12:30 AM', endsAt: inMs(45_000) };
    const timer = (family: string) => parts(widget(far, family)).find((p) => p.props.date);
    const times = [activity(far).compactTrailing, activity(lastMinute).compactTrailing, timer('systemSmall'), timer('systemMedium')];
    for (const time of times) {
      expect(modifier(time, 'lineLimit')).toEqual([1]);
      expect(modifier(time, 'minimumScaleFactor')).toEqual([0.7]);
      expect(modifier(time, 'monospacedDigit')).toHaveLength(1);
    }
    expect(modifier(activity(far).compactTrailing, 'frame')).toEqual([{ maxWidth: 60, alignment: 'trailing' }]);
  });

  it('marks the island with the stage colour and says the state in words', () => {
    const island = activity(next);
    expect(modifier(island.compactLeading, 'foregroundStyle')).toEqual(['tomato']);
    expect(modifier(island.compactLeading, 'accessibilityLabel')).toEqual(['Next, Mau P, starts in']);
    expect(words(island.compactTrailing)).toEqual(['<timer>']);
    expect(modifier(island.minimal, 'accessibilityLabel')).toEqual(['Next, Mau P, 7:15 PM']);
    expect(modifier(activity(now).minimal, 'accessibilityLabel')).toEqual(['Now, Nala, until 3:30 PM']);
    expect(modifier(activity(none).minimal, 'accessibilityLabel')).toEqual(['Nothing else picked']);
    expect(activity(none).compactTrailing).toBeNull();
  });

  it('starts every stack at the left', () => {
    const stacks = parts([activity(next), widget(next, 'systemSmall'), widget(now, 'systemMedium')]).filter((p) => p.type === 'VStack');
    expect(stacks.map((p) => p.props.alignment)).toEqual(stacks.map(() => 'leading'));
  });
});
