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
import { typeScaleCap } from '../hooks/useTokens';

type Props = Record<string, unknown> & { children?: ReactNode; label?: string; accessibilityLabel?: string; onPress?: () => void };

const h = vi.hoisted(() => ({
  open: false,
  setOpen: vi.fn(),
  effects: [] as (() => void | (() => void))[],
  buttons: [] as { spoken: string; press: () => void; selected?: boolean }[],
  views: [] as Record<string, unknown>[],
  pills: undefined as Record<string, unknown> | undefined,
  texts: [] as { words: ReactNode; style: { fontFamily?: string }; cap?: unknown }[],
  screenReader: false as boolean | 'unknown',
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
    AccessibilityInfo: { setAccessibilityFocus: vi.fn(), isScreenReaderEnabled: async () => {
      if (h.screenReader === 'unknown') throw new Error('no answer');
      return h.screenReader;
    } },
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
      return el('div', { 'data-hidden': rest.accessibilityElementsHidden ? 'yes' : undefined, 'data-label': rest.accessibilityLabel, 'data-touch': rest.pointerEvents }, children);
    },
    Text: ({ children, style, maxFontSizeMultiplier }: Props) => {
      h.texts.push({ words: children, style: flat(style), cap: maxFontSizeMultiplier });
      return el('span', null, children);
    },
  };
});
vi.mock('react-native-reanimated', async () => {
  const { createElement: el } = await import('react');
  const entering = { duration: () => entering, withInitialValues: () => entering };
  const pills = ({ children, ...rest }: Props) => {
    h.pills = rest;
    return el('div', { 'data-pills': 'yes' }, children);
  };
  return { default: { View: pills }, FadeInLeft: entering };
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
  Object.assign(h, { buttons: [], views: [], texts: [], effects: [] });
  return renderToStaticMarkup(createElement(part, props)) as string;
};
const spoken = () => h.buttons.map((b) => b.spoken);
const tap = (label: string) => h.buttons.find((b) => b.spoken === label)!.press();
/** What a person sees, without the tags. */
const shown = (html: string) => html.replace(/<[^>]+>/g, '|').replace(/\|+/g, '|');

const kilo = makeFestivalSet({ artist: 'Kilo', artists: [{ name: 'Kilo' }], startTime: '18:00', endTime: '18:45' });
const words = setRowWords(kilo, { stageName: 'Main Stage', locale: 'en-US' });

/** The clock of the guard against a double tap. It outlives a test, so every test starts later. */
let clock = performance.now();
const later = (ms: number) => void vi.spyOn(performance, 'now').mockReturnValue((clock += ms));

beforeEach(() => {
  Object.assign(h, { open: false, fontScale: 1, width: 390, back: undefined, screenReader: false });
  vi.clearAllMocks();
  later(10_000);
});

/** What an open choice leaves behind for the next one. Each test ends without one. */
const cleanups: (void | (() => void))[] = [];
const runEffects = () => void cleanups.push(...h.effects.map((run) => run()));
afterEach(() => cleanups.splice(0).forEach((clean) => clean?.()));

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

  it('has one sign and nothing at the end for a null end', () => {
    const html = render(SetRow, { words, onOpen: vi.fn(), pick: { current: 'must', onPick: vi.fn() }, end: null });
    expect(spoken()).toEqual(['Kilo, 6:00 PM to 6:45 PM, Main Stage, your pick: Must']);
    expect(html.split('<Svg').length - 1).toBe(1);
  });

  it('lets a finger on words at the end, or on the failed line, through to the row', () => {
    const above = (html: string, text: string) => html.slice(0, html.indexOf(text)).match(/<div[^>]*>(?:<span>)?$/)![0];
    expect(above(render(SetRow, { words, onOpen: vi.fn(), end: '15 min left' }), '15 min left')).toContain('data-touch="none"');
    const failed = render(SetRow, { words, onOpen: vi.fn(), pick: { current: 'must', onPick: vi.fn(), sync: 'failed', onRetry: vi.fn() } });
    expect(above(failed, 'Pick not saved.')).toContain('data-touch="none"');
  });

  it('puts any end at the edge, on the side of the pick signs', () => {
    const atEdge = () => h.views.some((v) => (v.style as { marginLeft?: string }).marginLeft === 'auto');
    for (const end of ['15 min left', createElement('i', null, 'flag')]) {
      render(SetRow, { words, end });
      expect(atEdge()).toBe(true);
    }
    render(SetRow, { words, pick: { current: null, onPick: vi.fn() } });
    expect(atEdge()).toBe(true);
    render(SetRow, { words, end: null });
    expect(atEdge()).toBe(false);
  });

  it('closes an open choice when the finger leaves it, not when it lands', () => {
    h.open = true;
    render(PickMark, { name: 'Papa', current: null, onPick: vi.fn() });
    runEffects();
    later(400);
    h.open = false;
    render(SetRow, { words, onOpen: vi.fn() });
    // The rows would move under the finger. A scroll ends without onTouchEnd, so it keeps the choice.
    expect(h.views.filter((v) => v.onTouchStart || v.onTouchMove || v.onTouchCancel)).toEqual([]);
    (h.views.find((v) => v.onTouchEnd)!.onTouchEnd as () => void)();
    expect(h.setOpen.mock.calls).toEqual([[false]]);
  });

  it('acts on the row that was pressed and closes the open choice of another', () => {
    h.open = true;
    render(PickMark, { name: 'Papa', current: null, onPick: vi.fn() });
    runEffects();
    later(400);
    h.open = false;
    const onOpen = vi.fn();
    render(SetRow, { words, onOpen, pick: { current: null, onPick: vi.fn() } });
    const release = h.views.find((v) => v.onTouchEnd)!.onTouchEnd as () => void;
    h.buttons[0]!.press();
    release();
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(h.setOpen.mock.calls).toEqual([[false]]);
    // The sign: it opens its own choice, and the release does not close that again.
    h.setOpen.mockClear();
    tap('Pick Kilo');
    release();
    expect(h.setOpen.mock.calls).toEqual([[true], [false]]);
    h.open = true;
    render(PickMark, { name: 'Kilo', current: null, onPick: vi.fn() });
    runEffects();
    h.setOpen.mockClear();
    release();
    expect(h.setOpen).not.toHaveBeenCalled();
  });

  it('keeps a touch on the open pills from the row, which would close them', () => {
    h.open = true;
    render(PickMark, { name: 'Kilo', current: null, onPick: vi.fn() });
    const stopPropagation = vi.fn();
    (h.pills!.onTouchEnd as (e: object) => void)({ stopPropagation });
    expect(stopPropagation).toHaveBeenCalledTimes(1);
  });

  it('does not open the set with the second half of a double tap on its sign', () => {
    h.open = true;
    const onOpen = vi.fn();
    render(SetRow, { words, onOpen, pick: { current: null, onPick: vi.fn() } });
    runEffects();
    later(250);
    h.buttons[0]!.press();
    expect(onOpen).not.toHaveBeenCalled();
    later(150);
    h.buttons[0]!.press();
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  describe('takes a touch from all that is in it while the rows have just moved', () => {
    const openKilo = () => {
      h.open = true;
      render(PickMark, { name: 'Kilo', current: null, onPick: vi.fn() });
      runEffects();
    };
    /** Whether the row keeps a finger that lands now from its button, its sign and its end. */
    const takes = () => {
      h.open = false;
      render(SetRow, { words, onOpen: vi.fn() });
      return (h.views.find((v) => v.onTouchEnd)!.onStartShouldSetResponderCapture as () => boolean)();
    };
    const release = () => (h.views.find((v) => v.onTouchEnd)!.onTouchEnd as () => void)();
    const settled = () => new Promise((done) => setTimeout(done));

    it('after the pills opened', () => {
      openKilo();
      later(399);
      expect(takes()).toBe(true);
      later(1);
      expect(takes()).toBe(false);
    });

    it('after a pill was tapped', () => {
      openKilo();
      later(400);
      expect(takes()).toBe(false);
      openKilo();
      later(400);
      tap('Maybe: Kilo');
      expect(takes()).toBe(true);
      later(399);
      expect(takes()).toBe(true);
      later(1);
      expect(takes()).toBe(false);
    });

    it('after a tap on a row closed the pills, and not after a tap with none open', () => {
      expect(takes()).toBe(false);
      release();
      expect(takes()).toBe(false);
      openKilo();
      later(400);
      expect(takes()).toBe(false);
      release();
      expect(takes()).toBe(true);
      later(400);
      expect(takes()).toBe(false);
    });

    it('not after the Back button, and never with a screen reader', async () => {
      openKilo();
      later(400);
      h.back!();
      expect(takes()).toBe(false);
      h.screenReader = true;
      openKilo();
      await settled();
      expect(takes()).toBe(false);
      openKilo();
      tap('Maybe: Kilo');
      await settled();
      expect(takes()).toBe(false);
    });

    it('not when the phone cannot tell if there is a screen reader', async () => {
      h.screenReader = 'unknown';
      openKilo();
      expect(takes()).toBe(true);
      await settled();
      expect(takes()).toBe(false);
    });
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

  it('writes a Must name heavier than the others', () => {
    const face = (current: 'must' | 'maybe') => {
      render(TimeRow, { words: timeRowWords(alpha), pick: { current } });
      return h.texts.find((t) => t.words === 'Alpha')!.style.fontFamily;
    };
    expect(face('maybe')).toMatch(/600|SemiBold/i);
    expect(face('must')).toMatch(/700|(?<!Semi)Bold/i);
  });

  it('gives a meeting point its own sign at the end, and no pick', () => {
    const flag = createElement('i', null, 'flag');
    const html = render(TimeRow, { words: timeRowWords(alpha, { locale: 'en-US' }), onOpen: vi.fn(), end: flag, children: 'jordan and sam' });
    expect(shown(html)).toContain('|Until 3 PM|jordan and sam|flag|');
    expect(spoken()).toHaveLength(1);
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
    later(400);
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

  it('does not let the second half of a double tap on the sign pick, or close the three', () => {
    h.open = true;
    const onPick = vi.fn();
    render(PickMark, { name: 'Kilo', current: null, onPick });
    runEffects();
    later(399);
    tap('Maybe: Kilo');
    closeOpenPick();
    expect(onPick).not.toHaveBeenCalled();
    expect(h.setOpen).not.toHaveBeenCalled();
    later(1);
    tap('Maybe: Kilo');
    expect(onPick).toHaveBeenCalledWith('maybe');
  });

  it('closes the open one when a second one opens', () => {
    h.open = true;
    render(PickMark, { name: 'Kilo', current: 'must', onPick: vi.fn() });
    runEffects();
    expect(h.setOpen).not.toHaveBeenCalled();
    render(PickMark, { name: 'Papa', current: null, onPick: vi.fn() });
    runEffects();
    expect(h.setOpen.mock.calls).toEqual([[false]]);
  });

  it('keeps the newer choice closable when the older one goes away after it', () => {
    h.open = true;
    render(PickMark, { name: 'Kilo', current: 'must', onPick: vi.fn() });
    const older = h.effects.map((run) => run());
    render(PickMark, { name: 'Papa', current: null, onPick: vi.fn() });
    runEffects();
    older.forEach((clean) => clean?.());
    h.setOpen.mockClear();
    later(400);
    closeOpenPick();
    expect(h.setOpen.mock.calls).toEqual([[false]]);
  });

  it('draws the dot of a pick that waits and the sign of one that failed, and neither once it is saved', () => {
    const marks = (sync: 'queued' | 'failed' | null) => {
      const html = render(PickMark, { name: 'Kilo', current: 'must', onPick: vi.fn(), sync });
      const over = h.views.filter((v) => (v.style as { position?: string }).position === 'absolute').length;
      return [over, html.split('<Svg').length - 1];
    };
    expect(marks(null)).toEqual([0, 0]);
    expect(marks('queued')).toEqual([1, 0]);
    expect(marks('failed')).toEqual([1, 1]);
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

  it('leaves only the live "Leave now" to a screen reader beside the button of a list', () => {
    let hidden = 0;
    let read = '';
    for (const [tag, text] of render(NextLead, { ...base, leaveNow: true }).matchAll(/<[^>]+>|([^<]+)/g).map((m) => [m[0], m[1]])) {
      if (text) read += hidden ? '' : text;
      else if (tag!.startsWith('</div')) hidden = Math.max(0, hidden - 1);
      else if (tag!.startsWith('<div') && (hidden || tag!.includes('data-hidden'))) hidden += 1;
    }
    expect(read).toBe('Leave now');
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

  it('draws the answer at 32 on a phone under 360, and at 48 on the others', () => {
    const largest = () => {
      render(NextLead, { ...base, size: 'page' });
      return Math.max(...h.texts.map((t) => (t.style as { fontSize?: number }).fontSize ?? 0));
    };
    expect(largest()).toBe(48);
    h.width = 320;
    expect(largest()).toBe(32);
  });

  it('caps the answer at the text size of its own role, on every phone', () => {
    const cap = () => {
      render(NextLead, { ...base, size: 'page' });
      return h.texts.find((t) => [32, 48].includes((t.style as { fontSize?: number }).fontSize ?? 0))!.cap;
    };
    expect(typeScaleCap('display-lg')).toBeGreaterThan(1);
    expect(cap()).toBe(typeScaleCap('display-xl'));
    h.width = 320;
    expect(cap()).toBe(typeScaleCap('display-lg'));
  });
});

it('ProgressLine stays inside its ends', () => {
  const width = (value: number, max: number) => {
    render(ProgressLine, { value, max, label: 'Sets rated' });
    return h.views.map((v) => (v.style as { width?: string }).width).find(Boolean);
  };
  expect([width(3, 12), width(0, 0), width(13, 12)]).toEqual(['25%', '0%', '100%']);
});
