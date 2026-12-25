// @ts-expect-error -- @types/react-dom is not a mobile dependency; the call below is typed by usage
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement, type ComponentType, type ReactElement, type ReactNode } from 'react';
import { makeFestivalSet } from '@festie/shared/test-fixtures/festivalSet';
import { setRowWords, timeRowWords } from '@festie/shared/utils/dayRows';
import NextLead, { type NextLeadProps } from '../components/day/NextLead';
import PickMark, { closeOpenPick } from '../components/day/PickMark';
import ProgressLine from '../components/day/ProgressLine';
import SetRow from '../components/day/SetRow';
import TimeRow from '../components/day/TimeRow';

type Props = Record<string, unknown> & { children?: ReactNode; label?: string; accessibilityLabel?: string; onPress?: () => void };

const h = vi.hoisted(() => ({
  open: false,
  setOpen: vi.fn(),
  effects: [] as (() => void | (() => void))[],
  buttons: [] as { spoken: string; press: () => void; selected?: boolean }[],
  views: [] as Record<string, unknown>[],
  fontScale: 1,
  width: 390,
  back: undefined as (() => boolean) | undefined,
}));

vi.mock('react', async (original) => ({
  ...(await original<object>()),
  useState: () => [h.open, h.setOpen],
  useEffect: (fn: () => void) => void h.effects.push(fn),
}));
vi.mock('react-native', async () => {
  const { createElement: el } = await import('react');
  const flat = (style: unknown): object => Object.assign({}, ...[style].flat(5).filter(Boolean));
  return {
    AccessibilityInfo: { setAccessibilityFocus: vi.fn() },
    BackHandler: {
      addEventListener: (_: string, fn: () => boolean) => {
        h.back = fn;
        return { remove: () => (h.back = undefined) };
      },
    },
    findNodeHandle: () => null,
    Platform: { OS: 'ios' },
    StyleSheet: { create: (s: object) => s, absoluteFill: { position: 'absolute' } },
    useWindowDimensions: () => ({ fontScale: h.fontScale, width: h.width }),
    View: ({ children, style, ...rest }: Props) => {
      h.views.push({ ...rest, style: flat(style) });
      return el('div', { 'data-hidden': rest.accessibilityElementsHidden ? 'yes' : undefined, 'data-label': rest.accessibilityLabel }, children);
    },
    Text: ({ children }: Props) => el('span', null, children),
  };
});
vi.mock('react-native-reanimated', async () => {
  const { createElement: el } = await import('react');
  const entering = { duration: () => entering, withInitialValues: () => entering };
  return { default: { View: ({ children }: Props) => el('div', { 'data-pills': 'yes' }, children) }, FadeInLeft: entering };
});
vi.mock('../components/AppPressable', () => ({ default: (p: Props) => press(p.accessibilityLabel!, p) }));
vi.mock('../components/Button', () => ({ default: (p: Props) => press(p.accessibilityLabel ?? p.label!, p) }));
vi.mock('../components/IconButton', () => ({ default: (p: Props) => press(p.label!, p) }));
vi.mock('../components/PressableScale', () => ({ default: ({ children }: Props) => children }));
vi.mock('../components/LiveText',() => ({ default: ({ children }: Props) => children }));
vi.mock('../hooks/useHaptics', () => ({ useHaptics: () => ({ select: () => {} }) }));
vi.mock('../hooks/useReduceMotion', () => ({ useReduceMotion: () => false }));
vi.mock('../hooks/usePickPop', () => ({ useRepeatPress: () => () => false }));
vi.mock('@festie/shared/stores', () => ({ useUIStore: (pick: (s: object) => unknown) => pick({ theme: 'stage' }) }));

function press(spoken: string, p: Props): ReactElement {
  h.buttons.push({ spoken, press: () => p.onPress?.(), selected: (p.accessibilityState as { selected?: boolean } | undefined)?.selected });
  return createElement('button', { 'aria-label': spoken }, p.children);
}
const render = <P extends object>(part: ComponentType<P>, props: P): string => {
  Object.assign(h, { buttons: [], views: [], effects: [] });
  return renderToStaticMarkup(createElement(part, props)) as string;
};
const spoken = () => h.buttons.map((b) => b.spoken);
const tap = (label: string) => h.buttons.find((b) => b.spoken === label)!.press();
/** What a person sees, without the tags. */
const shown = (html: string) => html.replace(/<[^>]+>/g, '|').replace(/\|+/g, '|');

const kilo = makeFestivalSet({ artist: 'Kilo', artists: [{ name: 'Kilo' }], startTime: '18:00', endTime: '18:45' });
const words = setRowWords(kilo, { stageName: 'Main Stage', locale: 'en-US' });

beforeEach(() => {
  Object.assign(h, { open: false, fontScale: 1, width: 390, back: undefined });
  vi.clearAllMocks();
});

describe('SetRow', () => {
  it('opens the set from the row, and the pick at its end does not', () => {
    const onOpen = vi.fn();
    const html = render(SetRow, { words, onOpen, pick: { current: 'want-to-see', onPick: vi.fn() } });
    expect(spoken()).toEqual(['Kilo, 6:00 PM to 6:45 PM, Main Stage, your pick: Want', 'Kilo, your pick: Want. Change']);
    // Neither is inside the other: a screen reader reaches both.
    expect(html).not.toMatch(/<button[^>]*>(?:(?!<\/button>).)*<button/);
    tap('Kilo, your pick: Want. Change');
    expect(onOpen).not.toHaveBeenCalled();
    expect(h.setOpen).toHaveBeenCalledWith(true);
    h.buttons[0]!.press();
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('shows the words, the clash and the lines below, once for a screen reader', () => {
    const html = render(SetRow, {
      words,
      onOpen: vi.fn(),
      clash: { otherName: 'Papa', overlapMinutes: 40, more: 1, tight: false },
      children: 'Sam goes too',
      childrenSpoken: 'Sam goes too',
    });
    expect(shown(html)).toContain('|Kilo|6–6:45 PM, Main Stage|40 min clash with Papa and 1 more|Sam goes too|');
    expect(spoken()).toEqual(['Kilo, 6:00 PM to 6:45 PM, Main Stage, 40 min clash with Papa and 1 more, Sam goes too']);
    expect(html).toContain('data-hidden="yes"');
  });

  it('is one stop to read without a place to open', () => {
    const html = render(SetRow, { words, pick: { current: 'must' } });
    expect(spoken()).toEqual([]);
    expect(html).toContain('data-label="Kilo, 6:00 PM to 6:45 PM, Main Stage, your pick: Must"');
    expect(shown(html)).toContain('|Must|');
  });

  it('offers to save a failed pick again', () => {
    const onRetry = vi.fn();
    const html = render(SetRow, { words, pick: { current: 'must', onPick: vi.fn(), sync: 'failed', onRetry } });
    expect(shown(html)).toContain('Pick not saved.');
    tap('Try again');
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('keeps more room for the words at a large text size, so the end goes under them', () => {
    const minWidth = () => Math.max(...h.views.map((v) => Number((v.style as { minWidth?: number }).minWidth ?? 0)));
    render(SetRow, { words });
    expect(minWidth()).toBe(128);
    h.fontScale = 2;
    render(SetRow, { words });
    // Not 256: a time row at 320 has less than that.
    expect(minWidth()).toBe(160);
  });
});

describe('TimeRow', () => {
  const alpha = makeFestivalSet({ artist: 'Alpha', artists: [{ name: 'Alpha' }], startTime: '14:00', endTime: '15:00' });
  it('leads with the start in two lines, and in one on a 24-hour clock', () => {
    const row = (locale: string) =>
      shown(render(TimeRow, { words: timeRowWords(alpha, { stageName: 'Main Stage', locale }), pick: { current: null, onPick: vi.fn() }, onOpen: vi.fn() }));
    expect(row('en-US')).toContain('|2:00|PM|Alpha|Until 3 PM, Main Stage|');
    expect(spoken()).toEqual(['Alpha, 2:00 PM to 3:00 PM, Main Stage', 'Pick Alpha']);
    expect(row('de-DE')).toContain('|14:00|Alpha|Until 15:00, Main Stage|');
  });
});

describe('PickMark', () => {
  it('opens the three; a tap picks, and a tap on the chosen one takes the pick away', () => {
    h.open = true;
    const onPick = vi.fn();
    render(PickMark, { name: 'Kilo', current: 'must', onPick });
    expect(spoken()).toEqual(['Must See: Kilo', 'Want to See: Kilo', 'Maybe: Kilo']);
    expect(h.buttons.map((b) => b.selected)).toEqual([true, false, false]);
    tap('Maybe: Kilo');
    expect(onPick).toHaveBeenLastCalledWith('maybe');
    expect(h.setOpen).toHaveBeenLastCalledWith(false);
    tap('Must See: Kilo');
    expect(onPick).toHaveBeenLastCalledWith(null);
  });

  it('closes with the Back button and with a finger on another row, and then lets both go', () => {
    h.open = true;
    render(PickMark, { name: 'Kilo', current: 'must', onPick: vi.fn() });
    const cleanups = h.effects.map((run) => run());
    expect(h.back!()).toBe(true);
    expect(h.setOpen).toHaveBeenCalledTimes(1);
    closeOpenPick();
    expect(h.setOpen).toHaveBeenCalledTimes(2);
    cleanups.forEach((clean) => clean?.());
    expect(h.back).toBeUndefined();
    closeOpenPick();
    expect(h.setOpen).toHaveBeenCalledTimes(2);
  });

  it('says that a pick waits for signal', () => {
    render(PickMark, { name: 'Kilo', current: 'must', onPick: vi.fn(), sync: 'queued' });
    expect(spoken()).toEqual(['Kilo, your pick: Must, waiting to sync. Change']);
  });
});

describe('NextLead', () => {
  const base: NextLeadProps = {
    size: 'list',
    label: 'Next for you',
    big: 'in 40 min',
    name: 'Beta Collective',
    stageName: 'Forest Stage',
    spoken: 'Next for you: Beta Collective at Forest Stage, in 40 min. Open Now and Next.',
    leaveNow: false,
    timing: null,
    onOpen: vi.fn(),
  };
  it('is one button over a list', () => {
    render(NextLead, base);
    expect(spoken()).toEqual([base.spoken]);
  });

  it('shows the way on the page, and only with a place for the stage', () => {
    const page: NextLeadProps = { ...base, size: 'page', walk: '2 min walk', timing: 'There by about 6:33 PM', leaveNow: true };
    const html = shown(render(NextLead, { ...page, onGuide: vi.fn() }));
    expect(spoken()).toEqual(['Beta Collective', 'Guide me']);
    expect(html).toMatch(/Leave now.*Forest Stage.*2 min walk.*There by about 6:33 PM/);
    const without = shown(render(NextLead, page));
    expect(spoken()).toEqual(['Beta Collective']);
    expect(without).not.toContain('There by about');
  });
});

it('ProgressLine stays inside its ends', () => {
  const width = (value: number, max: number) => {
    render(ProgressLine, { value, max, label: 'Sets rated' });
    return h.views.map((v) => (v.style as { width?: string }).width).find(Boolean);
  };
  expect([width(3, 12), width(0, 0), width(13, 12)]).toEqual(['25%', '0%', '100%']);
});
