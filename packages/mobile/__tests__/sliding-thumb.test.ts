// The thumb of the segmented control and the day chips: at rest when it mounts, sliding only for a new choice.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { read } from './read-source';
import type { SlidingThumbHandle } from '../components/SegmentedControl';

// Mobile vitest has no RN renderer, so the thumb runs as a plain function with one ref and its effects.
const h = vi.hoisted(() => ({
  ref: null as { current: unknown } | null,
  reduceMotion: false,
  left: { set: vi.fn(), value: 0 },
}));
vi.mock('react', async (original) => ({
  ...(await original<object>()),
  useCallback: (fn: unknown) => fn,
  useRef: (initial: unknown) => (h.ref ??= { current: initial }),
  useImperativeHandle: (ref: { current: unknown }, make: () => unknown) => void (ref.current = make()),
  useLayoutEffect: (run: () => void) => run(),
}));
vi.mock('react-native', () => ({ View: 'View', Text: 'Text' }));
vi.mock('react-native-reanimated', () => ({
  default: { View: 'Animated.View' },
  useAnimatedStyle: () => ({}),
  useSharedValue: () => h.left,
  withSpring: (to: number) => ({ springTo: to }),
}));
vi.mock('../hooks/useTokens', () => ({ makeStyles: () => () => ({}) }));
vi.mock('../hooks/useReduceMotion', () => ({ useReduceMotion: () => h.reduceMotion }));
vi.mock('../hooks/useHaptics', () => ({}));
vi.mock('../lib/tabRole', () => ({}));
vi.mock('../components/PressableScale', () => ({ default: 'PressableScale' }));

const { SlidingThumb: slidingThumb } = await import('../components/SegmentedControl');
const thumb = { current: null as SlidingThumbHandle | null };
const render = (choice: string, x: number) => slidingThumb({ ref: thumb, choice, x, width: 80, style: null });

beforeEach(() => {
  h.ref = null;
  h.reduceMotion = false;
  h.left.set.mockClear();
});

describe('SlidingThumb', () => {
  it('does not move when it mounts', () => {
    render('fri', 16);
    expect(h.left.set).not.toHaveBeenCalled();
  });

  it('slides from the press handler, and the render that follows does not start it again', () => {
    render('fri', 16);
    thumb.current!.moveTo('sat', 104);
    render('sat', 104);
    expect(h.left.set).toHaveBeenCalledExactlyOnceWith({ springTo: 104 });
  });

  it('slides for a change from outside', () => {
    render('fri', 16);
    render('sat', 104);
    expect(h.left.set).toHaveBeenCalledExactlyOnceWith({ springTo: 104 });
  });

  it('jumps when the same choice gets a new place, as after a rotation', () => {
    render('sat', 104);
    render('sat', 212);
    expect(h.left.set).toHaveBeenCalledExactlyOnceWith(212);
  });

  it('jumps under Reduce Motion', () => {
    h.reduceMotion = true;
    render('fri', 16);
    thumb.current!.moveTo('sat', 104);
    expect(h.left.set).toHaveBeenCalledExactlyOnceWith(104);
  });
});

describe('controls that use the thumb', () => {
  it('draw the day pills, then the thumb, then the labels', () => {
    const src = read('components/ScheduleDayChips.tsx');
    const order = ['<View style={styles.pills}', '<SlidingThumb\n', '<AppPressable'].map((part) => src.indexOf(part));
    expect(order[0]).toBeGreaterThan(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(src).toContain('useInstantChoice(selectedDay, setSelectedDay)');
  });

  it('leave the segmented thumb alone for Grid, which opens a route', () => {
    expect(read('components/SegmentedControl.tsx')).toContain('if (option.momentary) onChange(option.value);');
    expect(read('components/schedule/ScheduleViewSwitcher.tsx')).toContain("momentary: v.key === 'grid'");
  });
});
