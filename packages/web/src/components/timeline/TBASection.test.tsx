import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { FestivalSet, Stage } from '@festie/shared/types';
import TBASection from './TBASection';

const stages = [{ id: 's1', name: 'Main' }, { id: 's2', name: 'Forest' }] as Stage[];
const mk = (id: string, stageId: string) => ({ id, stageId, artist: id, festivalId: 'f' }) as FestivalSet;

function renderTba(sets: FestivalSet[], allTba?: boolean) {
  return render(
    <TBASection
      sets={sets}
      stages={stages}
      getMyPick={() => null}
      getOtherPicks={() => []}
      canPick={false}
      currentFestival={null}
      getStageColor={() => '#ff3366'}
      onSavePick={vi.fn()}
      onOpenDetail={vi.fn()}
      allTba={allTba}
    />,
  );
}

describe('TBASection', () => {
  it('groups by stage in festival order with counts, unknown stage last', () => {
    const { container } = renderTba([mk('z', 's2'), mk('y', 's1'), mk('x', 's1'), mk('w', 'gone')]);
    const headers = [...container.querySelectorAll('[data-stage-header]')].map((h) =>
      h.textContent?.replace(/\s+/g, ' ').trim(),
    );
    expect(headers).toEqual(['Main · 2', 'Forest · 1', 'Stage not set · 1']);
  });

  it('shows the times-not-out heading when allTba', () => {
    renderTba([mk('a', 's1')], true);
    expect(screen.getByText("Set times aren't out yet")).toBeTruthy();
    expect(screen.getByText(/Pick sets now/)).toBeTruthy();
  });

  it('lets few stages fill the card from its own padding, with no centring or width cap that indents them', () => {
    const { container } = renderTba([mk('a', 's1'), mk('b', 's2')], true);
    const grid = container.querySelector('[data-stage-header]')!.parentElement!.parentElement!;
    expect(grid.className).toContain('minmax(220px,1fr)');
    expect(grid.className).not.toContain('justify-center');
    expect(grid.className).not.toContain('560px');
  });

  it('wraps a lone lane (no stages yet) into columns instead of one long list, and keeps lanes stacked when there are stages', () => {
    const lone = renderTba([mk('a', 'gone'), mk('b', 'gone'), mk('c', 'gone')], true);
    const loneSets = lone.container.querySelector('[data-tba-sets]')!;
    expect(loneSets.className).toContain('grid-cols-[repeat(auto-fill,minmax(220px,1fr))]');
    expect(loneSets.children).toHaveLength(3);
    lone.unmount();
    const { container } = renderTba([mk('a', 's1'), mk('b', 's2')], true);
    for (const lane of container.querySelectorAll('[data-tba-sets]')) {
      expect(lane.className).toContain('flex-col');
      expect(lane.className).not.toContain('grid-cols');
    }
  });

  it('stretches each stage column into a tinted lane the full height of the card', () => {
    const { container } = renderTba([mk('a', 's1'), mk('b', 's2')], true);
    const column = container.querySelector('[data-stage-header]')!.parentElement!;
    const grid = column.parentElement!;
    expect(grid.className).toContain('flex-1');
    expect(grid.parentElement!.className).toContain('flex-col');
    expect(column.className).toContain('bg-[var(--color-overlay-2)]');
  });

  it('labels each pick button with its word and the artist, and keeps the card inside the page gutter', () => {
    const { container } = render(
      <TBASection
        sets={[mk('a', 's1')]}
        stages={stages}
        getMyPick={() => null}
        getOtherPicks={() => []}
        canPick
        currentFestival={null}
        getStageColor={() => '#ff3366'}
        onSavePick={vi.fn()}
        onOpenDetail={vi.fn()}
        allTba
      />,
    );
    for (const [name, word] of [['Must See', 'Must'], ['Want to See', 'Want'], ['Maybe', 'Maybe']] as const) {
      expect(screen.getByRole('button', { name: new RegExp(`^${name}: `) })).toHaveTextContent(word);
      expect(screen.getByRole('button', { name: new RegExp(`^${name}: `) }).className).toContain('min-h-11');
    }
    expect(container.firstElementChild).toHaveClass('max-sm:mx-4', 'max-md:mx-6');
  });

  it('draws an active Must as a coral outline with a coral glyph, never a coral fill', () => {
    render(
      <TBASection
        sets={[mk('a', 's1')]}
        stages={stages}
        getMyPick={() => 'must'}
        getOtherPicks={() => []}
        canPick
        currentFestival={null}
        getStageColor={() => '#ff3366'}
        onSavePick={vi.fn()}
        onOpenDetail={vi.fn()}
      />,
    );
    const must = screen.getByRole('button', { name: /^Must See: / });
    expect(must.className).toContain('border-priority-must');
    expect(must.className).not.toContain('bg-[var(--color-accent-coral');
    expect(must.className).not.toContain('border-[var(--color-border)]');
    expect(must.querySelector('svg')?.getAttribute('class')).toContain('text-priority-must');
  });

  it('heads a mixed day with an h2 and each stage lane with an h3, and names a pick without the raw token', () => {
    const { container } = render(
      <TBASection
        sets={[mk('a', 's1')]}
        stages={stages}
        getMyPick={() => 'want-to-see'}
        getOtherPicks={() => []}
        canPick={false}
        currentFestival={null}
        getStageColor={() => '#ff3366'}
        onSavePick={vi.fn()}
        onOpenDetail={vi.fn()}
      />,
    );
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Times not announced yet');
    expect(container.querySelector('h3[data-stage-header]')).not.toBeNull();
    const open = container.querySelector('button[aria-label*="Time TBA"]')!;
    expect(open.getAttribute('aria-label')).not.toContain('want-to-see');
  });

  it('shows the real time of a timed set on an unknown stage and does not claim times are missing', () => {
    const timed = { ...mk('a', 'gone'), startTime: '21:00', endTime: '22:30' } as FestivalSet;
    renderTba([timed]);
    expect(screen.getByText('9–10:30 PM')).toBeTruthy();
    expect(screen.getByText('Stage not set yet')).toBeTruthy();
    expect(screen.queryByText('Times not announced yet')).toBeNull();
    expect(screen.getByRole('button', { name: /9:00 PM to 10:30 PM/ })).toBeTruthy();
  });

  it.each([true, false])('shows and speaks the start of a set with no end, and never says its time is missing (allTba %s)', (allTba) => {
    renderTba([{ ...mk('a', 's1'), startTime: '20:00', endTime: '' } as FestivalSet], allTba);
    expect(screen.getByText('8 PM')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'a at Main, 8:00 PM' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('End times not announced yet');
  });

  it('lists the crew who picked a set with their photo or initials', () => {
    const { container } = render(
      <TBASection
        sets={[mk('a', 's1')]}
        stages={stages}
        getMyPick={() => null}
        getOtherPicks={() => [
          { profileId: 'p1', priority: 'must', name: 'Ana Cruz', avatarUrl: '/uploads/avatars/ana.webp?v=1' },
          { profileId: 'p2', priority: 'maybe' },
        ]}
        canPick={false}
        currentFestival={null}
        getStageColor={() => '#ff3366'}
        onSavePick={vi.fn()}
        onOpenDetail={vi.fn()}
      />,
    );
    expect(screen.getByRole('list', { name: '2 crew members picked this' })).toBeTruthy();
    const [ana, nameless] = screen.getAllByRole('listitem');
    expect(ana).toHaveAccessibleName('Ana Cruz (Must See)');
    expect(ana!.querySelector('img')).toHaveAttribute('src', '/uploads/avatars/ana.webp?v=1');
    expect(nameless).toHaveAccessibleName('Crew member (Maybe)');
    expect(nameless!.querySelectorAll('[data-letters="CM"]')).toHaveLength(1);
    // The list item already names the person, so the picture must not repeat it.
    expect(container.querySelector('[role="listitem"] [role="img"]')).toBeNull();
  });

  it('keeps the times-not-announced heading when a set has no time', () => {
    renderTba([mk('a', 's1')]);
    expect(screen.getByText('Times not announced yet')).toBeTruthy();
  });
});
