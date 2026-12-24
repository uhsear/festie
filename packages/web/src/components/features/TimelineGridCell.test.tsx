import { describe, it, expect, vi } from 'vitest';
import { makeFestivalSet } from '@festie/shared/test-fixtures/festivalSet';
import { fireEvent, render, screen } from '@testing-library/react';
import type { FestivalSet } from '@festie/shared/types';
import type { ClashMark, GridCrewAvatars } from '@festie/shared/utils';
import TimelineGridCell, { type TileEntrance } from './TimelineGridCell';
import { useArtistSheetStore } from '@festie/shared/stores/artistSheetStore';

const ROW_HEIGHT = 36;

function makeSet(id: string): FestivalSet {
  return makeFestivalSet({ id, artist: id });
}

function renderCell(
  id: string,
  topSlot: number,
  spanSlots: number,
  myPick: 'must' | 'want-to-see' | null = null,
  extra: { clash?: ClashMark; compact?: boolean; tabbable?: boolean; canPick?: boolean; crew?: GridCrewAvatars; columnIndex?: number; entrance?: TileEntrance } = {},
) {
  const onNavKey = vi.fn();
  const { container } = render(
    <TimelineGridCell
      set={makeSet(id)}
      entrance={extra.entrance}
      stageName="Main"
      stageColor="#ff3366"
      columnIndex={extra.columnIndex ?? 0}
      topSlot={topSlot}
      spanSlots={spanSlots}
      rowHeight={ROW_HEIGHT}
      myPick={myPick}
      crew={extra.crew}
      compact={extra.compact ?? false}
      tabbable={extra.tabbable ?? true}
      clash={extra.clash}
      canPick={extra.canPick ?? true}
      festival={null}
      onNavKey={onNavKey}
      onActivate={vi.fn()}
      onSetClick={vi.fn()}
      onSavePick={vi.fn()}
    />,
  );
  return container.querySelector<HTMLElement>(`[data-set-id="${id}"]`)!;
}

function bounds(el: HTMLElement) {
  const rowStart = Number(el.style.gridRow.split(' / ')[0]) - 2;
  const top = rowStart * ROW_HEIGHT + parseFloat(el.style.marginTop);
  return { top, bottom: top + parseFloat(el.style.height) };
}

describe('TimelineGridCell artist name', () => {
  function renderNamed(set: FestivalSet, onSetClick = vi.fn(), over: { compact?: boolean; spanSlots?: number } = {}) {
    useArtistSheetStore.setState({ target: null, isOpen: false });
    render(
      <TimelineGridCell
        set={set}
        stageName="Main"
        stageColor="#ff3366"
        columnIndex={0}
        topSlot={0}
        spanSlots={over.spanSlots ?? 4}
        rowHeight={ROW_HEIGHT}
        myPick={null}
        crew={undefined}
        compact={over.compact ?? false}
        tabbable
        canPick
        festival={null}
        onNavKey={vi.fn()}
        onActivate={vi.fn()}
        onSetClick={onSetClick}
        onSavePick={vi.fn()}
      />,
    );
    return onSetClick;
  }

  it('opens the artist sheet and not the set, and the cell button still opens the set', () => {
    const onSetClick = renderNamed(makeSet('a'));
    fireEvent.click(screen.getByRole('button', { name: 'Open a' }));
    expect(useArtistSheetStore.getState()).toMatchObject({ isOpen: true, target: { title: 'a' } });
    expect(onSetClick).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /^a, .* to .*, Main$/ }));
    expect(onSetClick).toHaveBeenCalledTimes(1);
  });

  it('leaves a short tile to the cell button so a tap still opens the set', () => {
    const onSetClick = renderNamed(makeSet('a'), vi.fn(), { spanSlots: 1 });
    expect(screen.queryByRole('button', { name: 'Open a' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^a, / }));
    expect(onSetClick).toHaveBeenCalledTimes(1);
    expect(useArtistSheetStore.getState().isOpen).toBe(false);
  });

  it('leaves a compact tile to the cell button', () => {
    const onSetClick = renderNamed(makeSet('a'), vi.fn(), { compact: true });
    expect(screen.queryByRole('button', { name: 'Open a' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^a, / }));
    expect(onSetClick).toHaveBeenCalledTimes(1);
  });

  it('keeps the name target the size of the text on a full tile', () => {
    renderNamed(makeSet('a'));
    expect(screen.getByRole('button', { name: 'Open a' }).className).not.toContain('before:-inset-y-3');
  });

  it('opens each B2B artist on its own', () => {
    renderNamed(makeFestivalSet({ id: 'b', artist: 'X b2b Y', artists: [{ name: 'X' }, { name: 'Y' }] }));
    fireEvent.click(screen.getByRole('button', { name: 'Open Y' }));
    expect(useArtistSheetStore.getState().target?.title).toBe('Y');
  });
});

describe('TimelineGridCell block placement', () => {
  it('keeps back-to-back sets with fractional slots from overlapping', () => {
    const a = renderCell('a', 0, 55 / 15);
    const b = renderCell('b', 55 / 15, 4);
    expect(a.style.gridRow).toBe('2 / 6');
    expect(b.style.gridRow).toBe('5 / 10');
    expect(bounds(a).bottom).toBeLessThanOrEqual(bounds(b).top);
  });

  it('uses the on-light accent ink for an active want-to-see pick', () => {
    const el = renderCell('c', 0, 4, 'want-to-see');
    const btn = el.querySelector<HTMLElement>('button[aria-pressed="true"]')!;
    expect(btn.className).toContain('--text-on-light-accent');
    expect(btn.getAttribute('aria-label')).not.toContain('(selected)');
  });

  it('draws an active must pick button as a coral outline, never a coral fill', () => {
    const must = renderCell('a', 0, 4, 'must').querySelector('.tl-pick-row button[aria-pressed="true"]')!;
    expect(must.className).toContain('border-priority-must');
    expect(must.className).not.toContain('bg-[var(--color-accent-coral');
    expect(must.querySelector('svg')?.getAttribute('class')).toContain('text-priority-must');
  });

  it('names each pick button after its set, so a screen reader can tell them apart', () => {
    const labels = [...renderCell('a', 0, 4, null).querySelectorAll('button[aria-pressed]')].map((b) =>
      b.getAttribute('aria-label'),
    );
    expect(labels).toHaveLength(3);
    for (const label of labels) expect(label).toMatch(/: a$/);
  });

  it('shows the pick row only when canPick is set', () => {
    expect(renderCell('d', 0, 4, null, { canPick: true }).querySelectorAll('button[aria-pressed]').length).toBeGreaterThan(0);
    expect(renderCell('e', 0, 4, null, { canPick: false }).querySelectorAll('button[aria-pressed]').length).toBe(0);
  });

  it('draws a hatched bar for each clash segment and names the clash for screen readers', () => {
    const clash: ClashMark = { segments: [{ from: 0.5, to: 1 }], withIds: ['b'], overlapMin: 25, text: 'Clashes with Beta · Forest' };
    const el = renderCell('d', 0, 4, 'want-to-see', { clash });
    const bars = el.querySelectorAll<HTMLElement>('[data-clash-hatch]');
    expect(bars).toHaveLength(1);
    expect(el.querySelectorAll('[data-clash-minutes]')).toHaveLength(1);
    expect(el.querySelector('[data-clash-minutes]')!.textContent).toBe('25m');
    expect(el.querySelector('svg.lucide-triangle-alert')).toBeNull();
    expect(el.className).not.toContain('border-[var(--color-clash)]');
    expect(bars[0]!.style.top).toBe('50%');
    expect(bars[0]!.style.height).toBe('50%');
    expect(el.textContent).toContain('Clashes with Beta · Forest');
    expect(el.querySelector<HTMLElement>('[data-open]')!.title).toBe('Clashes with Beta · Forest');
  });

  it('compact hides the pick buttons and shows the pick icon', () => {
    const el = renderCell('e', 0, 4, 'want-to-see', { compact: true });
    expect(el.querySelector('button[aria-pressed]')).toBeNull();
    expect(el.querySelector('svg')).not.toBeNull();
  });

  it('tabbable=false takes the open button out of the tab order', () => {
    const el = renderCell('f', 0, 4, null, { tabbable: false });
    expect(el.querySelector<HTMLElement>('[data-open]')!.tabIndex).toBe(-1);
  });

  const crew: GridCrewAvatars = {
    total: 5,
    overflow: 2,
    label: '5 crew members picked this',
    shown: [
      { key: 'u1', name: 'Amy Lee', priority: 'must' },
      { key: 'u2', name: 'Bo', priority: 'want-to-see' },
      { key: 'u3', name: 'Cy', priority: 'maybe' },
    ],
  };

  const AVATAR = '[class*="ring-[1.5px]"]';

  it('draws up to three avatars plus +N and names the crew for screen readers', () => {
    const el = renderCell('a', 0, 4, null, { crew });
    expect(el.querySelectorAll(AVATAR)).toHaveLength(3);
    expect(el.textContent).toContain('+2');
    expect(el.textContent).toContain('5 crew members picked this: Amy Lee (Must See)');
    expect(el.textContent).not.toContain('(must)');
  });

  it('falls back to the count on compact cells', () => {
    const el = renderCell('a', 0, 4, null, { crew, compact: true });
    expect(el.querySelectorAll(AVATAR)).toHaveLength(0);
    expect(el.textContent).not.toContain('+2');
    expect(el.textContent).toContain('5');
  });

  it('with no active crew (no avatars) shows the plain count on a full-size cell', () => {
    const el = renderCell('a', 0, 4, null, { crew: { total: 4, shown: [], overflow: 0, label: '4 others picked this' } });
    expect(el.querySelectorAll(AVATAR)).toHaveLength(0);
    expect(el.textContent).toContain('4');
    expect(el.textContent).toContain('4 others picked this');
    expect(el.textContent).not.toContain('others picked this:');
  });
});

describe('TimelineGridCell time', () => {
  it('prints the same range as the cards, and speaks both times in full', () => {
    const el = renderCell('a', 0, 4);
    // No-break spaces: the tile may wrap after the dash, never before PM.
    expect(el.textContent).toContain('2–3\u00A0PM');
    expect(el.textContent).toContain('a, 2:00 PM to 3:00 PM, Main');
  });
});

describe('TimelineGridCell keyboard', () => {
  it('reports key presses from the open and pick buttons with its set id, and focus as activation', () => {
    const onNavKey = vi.fn();
    const onActivate = vi.fn();
    const { container } = render(
      <TimelineGridCell
        set={makeSet('a')}
        stageName="Main"
        stageColor="#ff3366"
        columnIndex={0}
        topSlot={0}
        spanSlots={4}
        rowHeight={ROW_HEIGHT}
        myPick={null}
        crew={undefined}
        compact={false}
        tabbable
        canPick
        festival={null}
        onNavKey={onNavKey}
        onActivate={onActivate}
        onSetClick={vi.fn()}
        onSavePick={vi.fn()}
      />,
    );
    const open = container.querySelector<HTMLElement>('[data-open]')!;
    const pick = container.querySelector<HTMLElement>('button[aria-pressed]')!;
    fireEvent.keyDown(open, { key: 'ArrowRight' });
    fireEvent.keyDown(pick, { key: 'ArrowDown' });
    expect(onNavKey.mock.calls.map(([e, id]) => [e.key, id])).toEqual([
      ['ArrowRight', 'a'],
      ['ArrowDown', 'a'],
    ]);
    fireEvent.focus(pick);
    expect(onActivate).toHaveBeenCalledWith('a');
  });

  it('activates on click with no focus event (Safari does not focus buttons on click)', () => {
    const onActivate = vi.fn();
    const { container } = render(
      <TimelineGridCell
        set={makeSet('a')}
        stageName="Main"
        stageColor="#ff3366"
        columnIndex={0}
        topSlot={0}
        spanSlots={4}
        rowHeight={ROW_HEIGHT}
        myPick={null}
        crew={undefined}
        compact={false}
        tabbable
        canPick
        festival={null}
        onNavKey={vi.fn()}
        onActivate={onActivate}
        onSetClick={vi.fn()}
        onSavePick={vi.fn()}
      />,
    );
    fireEvent.click(container.querySelector<HTMLElement>('[data-open]')!);
    expect(onActivate).toHaveBeenCalledTimes(1);
    fireEvent.click(container.querySelector<HTMLElement>('button[aria-pressed]')!);
    expect(onActivate).toHaveBeenCalledTimes(2);
    expect(onActivate).toHaveBeenLastCalledWith('a');
  });
  it('marks the pick row so a fine pointer shows only the chosen pick until the tile is hovered or focused', () => {
    const cell = renderCell('pickrow', 0, 4, 'want-to-see', { canPick: true });
    const row = cell.querySelector('.tl-pick-row');
    expect(row).not.toBeNull();
    // Opacity, not display: every button stays focusable by keyboard.
    expect(row!.querySelectorAll('button[aria-pressed]')).toHaveLength(3);
  });
});

describe('TimelineGridCell touch screens', () => {
  it('removes the tile pick buttons from view and the accessibility tree on a coarse pointer', () => {
    const cell = renderCell('touch', 0, 4, null, { canPick: true });
    // Tailwind arbitrary variant: display:none under (pointer:coarse), which also drops the buttons from the a11y tree.
    expect(cell.querySelector('.tl-pick-row')!.className).toContain('[@media(pointer:coarse)]:hidden');
  });
});

describe('TimelineGridCell badge layout', () => {
  const clash: ClashMark = { segments: [{ from: 0, to: 1 }], withIds: ['b'], overlapMin: 50, text: 'Clashes with B' };
  const crew: GridCrewAvatars = {
    total: 2,
    overflow: 0,
    label: '2 crew members picked this',
    shown: [
      { key: 'u1', name: 'Amy Lee', priority: 'must' },
      { key: 'u2', name: 'Bo', priority: 'want-to-see' },
    ],
  };
  const AVATAR = '[class*="ring-[1.5px]"]';
  const absolute = (el: Element | null) => {
    for (let n = el; n; n = n.parentElement) if (n.className?.toString().split(' ').includes('absolute')) return true;
    return false;
  };

  it('puts the clash minutes and the pick glyph in the title row, beside the title and not over it', () => {
    const el = renderCell('a', 0, 4, 'want-to-see', { clash });
    const minutes = el.querySelector('[data-clash-minutes]')!;
    const row = minutes.closest('div')!;
    expect(row.contains(el.querySelector('[title="a"]'))).toBe(true);
    expect(row.contains(el.querySelector('[data-pick-glyph]'))).toBe(true);
    expect(absolute(minutes)).toBe(false);
  });

  it('keeps the crew avatars out of the title row, in the bottom row', () => {
    const el = renderCell('a', 0, 4, null, { clash, crew });
    const avatar = el.querySelector(AVATAR)!;
    expect(el.querySelector('[data-clash-minutes]')!.closest('div')!.contains(avatar)).toBe(false);
    expect(absolute(avatar)).toBe(false);
  });

  it('shows the pick as a small glyph, and the pick buttons are not the 40px tile', () => {
    const el = renderCell('a', 0, 4, 'want-to-see');
    expect(el.querySelector('[data-pick-glyph] svg')!.getAttribute('class')).toContain('w-3.5');
    // Without a display class the glyph sits in a 24px text line and pushes the time away from the name.
    expect(el.querySelector('[data-pick-glyph]')).toHaveClass('flex');
    for (const b of el.querySelectorAll('button[aria-pressed]')) expect(b.className).not.toContain('min-w-10');
    expect(absolute(el.querySelector('.tl-pick-row'))).toBe(false);
  });

  it('moves the crew count into the title row on a block too short for a bottom row', () => {
    const el = renderCell('a', 0, 1.5, null, { crew });
    expect(el.querySelectorAll(AVATAR)).toHaveLength(0);
    expect(el.querySelector('[data-clash-minutes]')).toBeNull();
    expect(el.querySelector('svg.lucide-users')!.closest('div')!.contains(el.querySelector('[title="a"]'))).toBe(true);
    expect(el.querySelector('.tl-pick-row')).toBeNull();
  });
});

describe('TimelineGridCell base', () => {
  it('paints its tint over an opaque ground so the now line behind it cannot show through', () => {
    const el = renderCell('opaque', 0, 4);
    expect(el.style.backgroundColor).toBe('var(--color-bg-primary)');
    expect(el.style.backgroundImage).toContain('linear-gradient');
    expect(el.className).not.toMatch(/(^|\s)opacity-/);
  });
});

describe('TimelineGridCell tap target and focus ring', () => {
  it('floors a short tile at 44px', () => {
    expect(renderCell('s1', 0, 1).style.height).toBe('44px');
  });

  it('clips the floor before the next set on the stage', () => {
    const { container } = render(
      <TimelineGridCell
        set={makeSet('s2')}
        stageName="Main"
        stageColor="#ff3366"
        columnIndex={0}
        topSlot={0}
        spanSlots={1}
        rowHeight={ROW_HEIGHT}
        maxHeightPx={34}
        myPick={null}
        crew={undefined}
        compact={false}
        tabbable
        canPick
        festival={null}
        onNavKey={vi.fn()}
        onActivate={vi.fn()}
        onSetClick={vi.fn()}
        onSavePick={vi.fn()}
      />,
    );
    expect(container.querySelector<HTMLElement>('[data-set-id="s2"]')!.style.height).toBe('34px');
  });

  it('draws the open button focus ring inside the clipped tile', () => {
    const open = renderCell('s3', 0, 4).querySelector('[data-open]')!;
    expect(open.className).toContain('focus-visible:outline-offset-[-2px]');
  });
});

describe('TimelineGridCell entrance animation', () => {
  const entering = (el: HTMLElement) => el.className.includes('animate-[timeline-set-enter');

  it('animates a block on the first screen in one of the first eight columns', () => {
    expect(entering(renderCell('top', 0, 4))).toBe(true);
  });

  it('skips the entrance for a block below the first screen and for a ninth column', () => {
    const below = renderCell('below', 40, 4);
    expect(entering(below)).toBe(false);
    expect(below.className).not.toContain('animation-delay');
    expect(entering(renderCell('far-column', 0, 4, null, { columnIndex: 8 }))).toBe(false);
  });
});

describe('TimelineGridCell after a day change', () => {
  it.each(['day-enter-next', 'day-enter-prev'] as const)('moves a first-screen block with %s and no stagger', (entrance) => {
    const el = renderCell('moved', 0, 4, null, { entrance, columnIndex: 3 });
    expect(el).toHaveClass(entrance);
    expect(el.className).not.toContain('animate-[timeline-set-enter');
    expect(el.className).not.toContain('animation-delay');
  });

  it('moves a block far down the grid too, since the grid keeps its scroll, and none mounted later', () => {
    expect(renderCell('below', 40, 4, null, { entrance: 'day-enter-next', columnIndex: 8 })).toHaveClass('day-enter-next');
    expect(renderCell('later', 0, 4, null, { entrance: 'none' }).className).not.toMatch(/day-enter|timeline-set-enter/);
  });
});
