import { describe, it, expect, vi } from 'vitest';
import { createRef } from 'react';
import { render, fireEvent } from '@testing-library/react';
import type { FestivalSet, Stage } from '@festie/shared/types';
import TimelineGrid, { axisTickUnderNowPill, resetGridEntrance } from './TimelineGrid';

const stage = (id: string, name: string) => ({ id, name }) as Stage;
const stages = [stage('s1', 'Main'), stage('s2', 'Forest'), stage('s3', 'Bass')];

function set(id: string, stageId: string, startTime: string, endTime: string): FestivalSet {
  return {
    id, festivalId: 'f', stageId, artist: id, startTime, endTime,
    createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
  } as FestivalSet;
}
const sets = [set('alpha', 's1', '10:00', '11:00'), set('beta', 's2', '10:30', '11:30'), set('gamma', 's1', '12:00', '13:00')];

function renderGrid(vpW: number, nowIndicator: number | null = null) {
  const gridRef = createRef<HTMLDivElement>();
  const utils = render(
    <TimelineGrid
      visibleStages={stages}
      timedSets={sets}
      timeBounds={{ minMin: 600, maxMin: 840, totalSlots: 16 }}
      selectedDay={0}
      rowHeight={36}
      vpW={vpW}
      nowIndicator={nowIndicator}
      clashMarks={new Map()}
      canPick={false}
      currentFestival={null}
      gridRef={gridRef}
      getMyPick={() => null}
      crewBySet={new Map()}
      getStageColor={() => '#ff3366'}
      onSetClick={vi.fn()}
      onSavePick={vi.fn()}
    />,
  );
  return { ...utils, root: gridRef.current! };
}

describe('TimelineGrid', () => {
  it('uses two-up 169px columns and no min width on a phone', () => {
    const { root } = renderGrid(390);
    expect(root.style.gridTemplateColumns).toContain('169px');
    expect(root.className).not.toContain('min-w-[800px]');
  });

  it.each([[390, 52], [1024, 70]])('widens the time column with large text at %i px, so the hour is not cut', (vpW, px) => {
    expect(renderGrid(vpW).root.style.gridTemplateColumns).toMatch(new RegExp(`^max\\(${px}px, 2\\.75rem\\) `));
  });

  it('keeps one tab stop and moves focus with arrow keys', () => {
    const { container } = renderGrid(1024);
    const open = (id: string) => container.querySelector<HTMLElement>(`[data-set-id="${id}"] [data-open]`)!;
    expect([...container.querySelectorAll<HTMLElement>('[data-open]')].filter((b) => b.tabIndex === 0)).toHaveLength(1);
    open('alpha').focus();
    fireEvent.keyDown(open('alpha'), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(open('beta'));
    fireEvent.keyDown(open('beta'), { key: 'ArrowLeft' });
    fireEvent.keyDown(open('alpha'), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(open('gamma'));
  });

  it('blanks the axis label under the NOW pill and prints the others', () => {
    // 75% of a 240 minute axis from 10:00 is 13:00, an axis label.
    const on = renderGrid(1024, 75);
    const labels = (c: HTMLElement) => [...c.querySelectorAll('[class*="sticky left-0"]')].map((n) => n.textContent);
    expect(labels(on.container)).not.toContain('1 PM');
    expect(labels(on.container)).toContain('12 PM');
    on.unmount();
    const off = renderGrid(1024, null);
    expect(labels(off.container)).toContain('1 PM');
    off.unmount();
    // 10:20 is 20 minutes past the 10:00 label, clear of it.
    const between = renderGrid(1024, (20 / 240) * 100 + 0);
    expect(labels(between.container)).toContain('10 AM');
  });

  it('labels whole hours only; the half hours keep their line without text', () => {
    const { container } = renderGrid(1024, null);
    const labels = [...container.querySelectorAll('[class*="sticky left-0"]')].map((n) => n.textContent);
    expect(labels.filter(Boolean)).toEqual(['10 AM', '11 AM', '12 PM', '1 PM']);
  });

  it('blanks the hour label that sits a pill below the now line, not only the one beside it', () => {
    const labels = (c: HTMLElement) => [...c.querySelectorAll('[class*="sticky left-0"]')].map((n) => n.textContent);
    // 11:10 at 36px per slot: the 11:00 label is centred 12px under its line, 24px above the now line, so the two pills overlap.
    const below = renderGrid(1024, (70 / 240) * 100);
    expect(labels(below.container)).not.toContain('11 AM');
    expect(labels(below.container)).toContain('12 PM');
  });

  it('finds the axis label under the pill by pixel distance at every zoom', () => {
    // 29px per slot (the 390 grid): 12:12 is 23px under 12:00's line and 11px from the label's centre.
    expect(axisTickUnderNowPill(12 * 60 + 12, 29)).toBe(12 * 60);
    // On the label, and 2 minutes before it (the pill reaches up into the label).
    expect(axisTickUnderNowPill(12 * 60, 29)).toBe(12 * 60);
    expect(axisTickUnderNowPill(11 * 60 + 58, 29)).toBe(12 * 60);
    // Clear of both neighbours: 12:20 is 39px under 12:00's line, and 12:30 has no label to hide.
    expect(axisTickUnderNowPill(12 * 60 + 20, 29)).toBeNull();
    expect(axisTickUnderNowPill(12 * 60 + 15, 36)).toBeNull();
    expect(axisTickUnderNowPill(12 * 60 + 30, 29)).toBeNull();
    // A tighter zoom (21px) leaves less room, so a later minute still collides.
    expect(axisTickUnderNowPill(12 * 60 + 20, 21)).toBe(12 * 60);
  });

  it('blanks the hour above for longer when the browser text is at 200%, because both labels are twice as tall', () => {
    const shows11 = () => {
      // 11:20 at 36px per slot is 48px under the 11:00 line.
      const { container, unmount } = renderGrid(390, (80 / 240) * 100);
      const labels = [...container.querySelectorAll('[class*="sticky left-0"]')].map((n) => n.textContent);
      unmount();
      return labels.includes('11 AM');
    };
    expect(shows11()).toBe(true);
    document.documentElement.style.fontSize = '32px';
    try {
      expect(shows11()).toBe(false);
    } finally {
      document.documentElement.style.fontSize = '';
    }
  });

  it('places the now line inside a track spanning only the time rows', () => {
    const { getByTestId } = renderGrid(1024, 75);
    const track = getByTestId('now-track');
    expect(track.style.gridRow).toBe('2 / span 16');
    expect(track.style.gridColumn).toBe('2 / -1');
    expect((track.firstElementChild as HTMLElement).style.top).toBe('75%');
  });

  it('draws the now line behind the set blocks and the NOW pill above the gutter', () => {
    const { getByTestId } = renderGrid(1024, 75);
    const line = getByTestId('now-line');
    const lineTrack = line.parentElement as HTMLElement;
    expect(lineTrack.className).toContain('z-[1]');
    expect(line.style.top).toBe('75%');
    // Blocks are z-[2], gutter labels z-5: the pill track must beat the labels, the line must lose to the blocks.
    expect(getByTestId('now-track').className).toContain('z-[8]');
    expect(getByTestId('now-track').querySelector('.timeline-now-label')).not.toBeNull();
    expect(line.classList.contains('timeline-now-label')).toBe(false);
  });

  it('puts a now-line segment inside the one block that is live, at the height of the line track', () => {
    // 56.25% of 16 slots is slot 9 = 12:15, inside gamma (12:00 to 13:00, slots 8 to 12) and in no other block.
    const { container } = renderGrid(1024, 56.25);
    const segments = container.querySelectorAll<HTMLElement>('[data-testid="now-line-in-block"]');
    expect(segments).toHaveLength(1);
    expect(segments[0]!.closest('[data-set-id]')!.getAttribute('data-set-id')).toBe('gamma');
    // One row (36px) below gamma's top, less the 1px the block sits below its row.
    expect(segments[0]!.style.top).toBe('35px');
  });
});

describe('TimelineGrid entrance', () => {
  const dayTwo = [set('delta', 's1', '10:00', '11:00')];
  const grid = (selectedDay: number, timedSets: FestivalSet[]) => (
    <TimelineGrid
      visibleStages={stages}
      timedSets={timedSets}
      timeBounds={{ minMin: 600, maxMin: 840, totalSlots: 16 }}
      selectedDay={selectedDay}
      rowHeight={36}
      vpW={390}
      nowIndicator={null}
      clashMarks={new Map()}
      canPick={false}
      currentFestival={null}
      gridRef={createRef<HTMLDivElement>()}
      getMyPick={() => null}
      crewBySet={new Map()}
      getStageColor={() => '#ff3366'}
      onSetClick={vi.fn()}
      onSavePick={vi.fn()}
    />
  );
  const tile = (c: HTMLElement, id: string) => c.querySelector<HTMLElement>(`[data-set-id="${id}"]`)!;
  const motion = /timeline-set-enter|day-enter/;

  it('staggers in once, moves tiles from the side of a new day, and stays still for a filter or a return', () => {
    resetGridEntrance();
    const { container, rerender, unmount } = render(grid(0, sets));
    expect(tile(container, 'alpha').className).toContain('timeline-set-enter');
    // A filter takes a tile away and brings it back: no second entrance.
    rerender(grid(0, sets.slice(1)));
    rerender(grid(0, sets));
    expect(tile(container, 'alpha').className).not.toMatch(motion);
    expect(tile(container, 'beta').className).toContain('timeline-set-enter');
    rerender(grid(1, dayTwo));
    expect(tile(container, 'delta')).toHaveClass('day-enter-next');
    rerender(grid(0, sets));
    expect(tile(container, 'alpha')).toHaveClass('day-enter-prev');
    unmount();
    const back = render(grid(0, sets));
    expect(tile(back.container, 'alpha').className).not.toMatch(motion);
  });

  it('shifts a last-column tile no further than its margin on a later day, so the scroller gains no width', () => {
    resetGridEntrance();
    const threeColumns = [set('epsilon', 's1', '10:00', '11:00'), set('zeta', 's3', '10:00', '11:00')];
    const { container, rerender } = render(grid(0, sets));
    const shift = (id: string) => tile(container, id).style.getPropertyValue('--day-shift');
    rerender(grid(1, threeColumns));
    expect(shift('zeta')).toBe('2px');
    expect(shift('epsilon')).toBe('');
    // Towards the start nothing can overflow, so an earlier day keeps the full move.
    rerender(grid(0, [set('eta', 's3', '10:00', '11:00')]));
    expect(shift('eta')).toBe('');
  });
});
