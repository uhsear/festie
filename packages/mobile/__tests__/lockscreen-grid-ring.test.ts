import { describe, expect, it, vi } from 'vitest';
import { Children, isValidElement, type ComponentType, type ReactElement, type ReactNode } from 'react';
import type { FestivalDay, FestivalSet, Priority, Stage } from '@festie/shared/types';
import { buildLockscreenPictures } from '@festie/shared/utils';
import LockscreenPoster from '../components/LockscreenPoster';

vi.mock('react-native', () => ({ View: 'View', Text: 'Text' }));
vi.mock('react-native-svg', () => ({ default: 'Svg', Path: 'Path' }));
vi.mock('../hooks/useTokens', () => ({ posterFont: () => ({ fontFamily: 'Font' }) }));
vi.mock('../components/ScheduleImagePoster', () => ({ default: 'ScheduleImagePoster' }));

type Props = Record<string, unknown> & { style?: Record<string, number | string | undefined>; children?: ReactNode };
type El = ReactElement<Props>;
/** Every element under a node; a component is called, so its boxes are in the list too. */
const all = (node: ReactNode): El[] =>
  Children.toArray(node).flatMap((child) => {
    if (!isValidElement<Props>(child)) return [];
    const inner = typeof child.type === 'function' ? (child.type as (p: Props) => ReactNode)(child.props) : child.props.children;
    return [child, ...all(inner)];
  });

const RATINGS: Priority[] = ['must', 'want-to-see', 'maybe'];
const sets = Array.from({ length: 6 }, (_, i) => ({
  id: `s${i}`, artist: `Artist Number ${i}`, stageId: 'a', dayIndex: 0, startTime: `${15 + i}:00`, endTime: `${15 + i}:50`,
})) as FestivalSet[];

// The web app has the same tests for its component (ScheduleImagePoster.test.tsx).
describe('the grid of the lock screen on the phone', () => {
  it('draws each stage name at the size of its column, with all dots on one line', () => {
    const names = ['Mainstage', 'Kinetic', 'Circuit', 'Forest', 'Amphitheatre', 'Cosmic', 'Stereo', 'Neon'];
    const model = buildLockscreenPictures({
      festival: { name: 'Test Festival' },
      sets: names.map((_, i) => ({ ...sets[0]!, id: `m${i}`, stageId: `st${i}` })),
      stages: names.map((name, i) => ({ id: `st${i}`, name, color: '#00e8d0' })) as Stage[],
      days: [{ id: 'd0', label: 'Friday', date: '2026-06-12' }] as FestivalDay[],
      picks: {}, dayIndex: 0, mode: 'full', theme: 'dark', width: 1179, height: 2556, savedAt: new Date(2026, 5, 1, 12, 0),
    });
    const [page] = model.pages;
    const draw = (LockscreenPoster as unknown as { type: ComponentType }).type as unknown as (p: object) => ReactNode;
    const drawn = all(draw({ model, page }));
    const u = model.width / 100;
    const rows = page!.grid!.columns.map((c) => {
      const row = drawn.find((e) => e.type === 'View' && e.props.style?.flexDirection === 'row' && e.props.style.left === c.x * u)!;
      const text = all(row.props.children).find((e) => e.type === 'Text')!;
      expect(text.props.children).toBe(c.short);
      expect(text.props.style!.fontSize, c.short).toBeCloseTo(c.sizeU * u, 5);
      return row;
    });
    expect(new Set(page!.grid!.columns.map((c) => c.sizeU)).size).toBeGreaterThan(1);
    expect(new Set(rows.map((r) => r.props.style!.height)).size).toBe(1);
    expect(Number(rows[0]!.props.style!.height)).toBeGreaterThan(page!.grid!.labelSizeU * u);
  });

  it('draws the ring of a pick at its own width, and keeps the text below the ring', () => {
    for (const theme of ['dark', 'light'] as const) {
      const model = buildLockscreenPictures({
        festival: { name: 'Test Festival' },
        sets,
        stages: [{ id: 'a', name: 'North', color: '#00e8d0' }] as Stage[],
        days: [{ id: 'd0', label: 'Friday', date: '2026-06-12' }] as FestivalDay[],
        picks: Object.fromEntries(sets.map((s, i) => [s.id, RATINGS[i % 3]!])),
        dayIndex: 0, mode: 'full', theme, width: 1179, height: 2556, savedAt: new Date(2026, 5, 1, 12, 0),
      });
      const [page] = model.pages;
      const blocks = page!.grid!.blocks.flatMap((b) => [b, { ...b, textPadU: 0.05, ringU: b.ringU && 0.2 }]);
      const draw = (LockscreenPoster as unknown as { type: ComponentType }).type as unknown as (p: object) => ReactNode;
      const drawn = all(draw({ model, page: { ...page!, grid: { ...page!.grid!, blocks } } }));
      const marks = drawn.filter((e) => e.type === 'Svg');
      expect(marks.length).toBeGreaterThan(0);
      for (const { props } of marks) expect([props.style?.minWidth, props.style?.minHeight]).toEqual([props.width, props.height]);
      const boxes = drawn.filter((e) => e.props.style?.borderWidth !== undefined);
      expect(boxes).toHaveLength(blocks.length);
      expect(blocks.filter((b) => b.ringU)).toHaveLength(theme === 'light' ? 12 : 4);
      const u = model.width / 100;
      blocks.forEach((b, i) => {
        const at = `${theme} ${b.artist}`;
        const style = boxes[i]!.props.style!;
        expect(Number(style.borderWidth), at).toBeCloseTo(b.ringU * u, 5);
        if (b.ringU) expect(style.borderColor, at).toBe(b.ring && !b.outline ? model.palette.text : b.outline);
        // A border moves the content in, so the space above the text is the border and the padding together.
        expect(Number(style.borderWidth) + Number(style.paddingTop), at).toBeCloseTo(Math.max(b.textPadU, b.ringU) * u, 5);
      });
    }
  });
});
