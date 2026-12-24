import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { FestivalSet } from '@festie/shared/types';
import { useArtistSheetStore } from '@festie/shared/stores/artistSheetStore';
import { artistNameSegments } from '@festie/shared/utils/artistSheet';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

const set = (over: Partial<FestivalSet>): FestivalSet => ({
  id: 's1',
  festivalId: 'f',
  stageId: 'st',
  startTime: '',
  endTime: '',
  createdAt: '',
  updatedAt: '',
  ...over,
});

describe('artist names open the shared artist sheet', () => {
  it('a set without times and a timed set both resolve to one target per artist', () => {
    const untimed = artistNameSegments(set({ artists: [{ name: 'Ana' }, { name: 'Bo' }] }));
    const timed = artistNameSegments(set({ artists: [{ name: 'Ana' }, { name: 'Bo' }], startTime: '20:00', endTime: '21:00' }));
    expect(untimed.map((s) => s.target.title)).toEqual(['Ana', 'Bo']);
    expect(timed).toEqual(untimed);
  });

  it('opening a target shows it and closing keeps it for the exit animation', () => {
    const [seg] = artistNameSegments(set({ artist: 'Solo' }));
    useArtistSheetStore.getState().open(seg!.target);
    expect(useArtistSheetStore.getState()).toMatchObject({ isOpen: true, target: { title: 'Solo' } });
    useArtistSheetStore.getState().close();
    expect(useArtistSheetStore.getState()).toMatchObject({ isOpen: false, target: { title: 'Solo' } });
  });

  it('the root layout mounts the one host', () => {
    expect(read('app/_layout.tsx')).toContain('<ArtistSheetHost />');
  });

  it.each([
    'components/SetCardMobile.tsx',
    'components/PlanRows.tsx',
    'components/CrewSuggestionStrip.tsx',
    'components/NowNextStrip.tsx',
    'components/DiscoverRow.tsx',
    'components/TBASection.tsx',
    'components/CaughtNowCard.tsx',
    'components/AlsoPickedSection.tsx',
    'components/OtherDayMatches.tsx',
    'components/SetContextSection.tsx',
    'components/CrewCompareSummary.tsx',
    'components/AnnouncedLineup.tsx',
    'components/AccountHistorySection.tsx',
    'app/crew-compare.tsx',
    'app/crew-plan.tsx',
    'components/crew/CrewTopPicksCard.tsx',
    'app/friend-picks.tsx',
    'app/caught.tsx',
    'app/rate.tsx',
    'app/wrap.tsx',
    'app/inbox.tsx',
    'components/ClashCards.tsx',
    'components/ClashPrompt.tsx',
    'components/MarkedNoSet.tsx',
    'components/NowSurface.tsx',
    'components/PlanQRScan.tsx',
  ])('%s renders artist names through ArtistName', (file) => {
    expect(read(file)).toMatch(/ArtistName(Runs|Button|Inline)?\b/);
  });

  it('the set card is one body button with the name as plain text', () => {
    const card = read('components/SetCardMobile.tsx');
    expect(card).not.toMatch(/<ArtistName/);
    expect(card.match(/onPress=\{onPress\}/g)).toHaveLength(1);
    expect(card).toMatch(/onPress=\{onPress\}[\s\S]{0,300}testID=\{`set-card-\$\{set\.id\}`\}/);
    expect(card).toContain('{...artistOpenActions(set, b2bSeparator)}');
  });

  it('the set card does not clip a B2B name, or any name or subtitle that shares its row with Listen and the crew', () => {
    const card = read('components/SetCardMobile.tsx');
    const limitOf = (style: string) => {
      const [, limit] = new RegExp(`<Text\\s+style=\\{${style}\\}\\s+numberOfLines=\\{([^}]*)\\}`).exec(card)!;
      return new Function('set', 'oneRow', `return ${limit}`);
    };
    const name = limitOf('\\[styles\\.artist,[^}]*');
    const one = set({ artists: [{ name: 'Ana' }] });
    const several = set({ artists: [{ name: 'Ana' }, { name: 'Bo' }] });
    expect(name(several, false)).toBeUndefined();
    expect(name(one, false)).toBe(2);
    expect(name(set({}), false)).toBe(2);
    expect(name(one, true)).toBeUndefined();
    expect(name(several, true)).toBeUndefined();
    const subtitle = limitOf('styles\\.subtitle');
    expect(subtitle(several, false)).toBe(2);
    expect(subtitle(several, true)).toBeUndefined();
  });

  it.each(['components/TimelineView.tsx', 'app/grid.tsx'])(
    '%s keeps the cell as the only target so tap and hold-to-pick still work',
    (file) => {
      expect(read(file)).not.toMatch(/ArtistName/);
    },
  );

  it.each([
    'components/SetCardMobile.tsx',
    'components/PlanRows.tsx',
    'components/SetContextSection.tsx',
    'components/AlsoPickedSection.tsx',
    'components/DiscoverRow.tsx',
    'components/NowNextStrip.tsx',
    'components/TBASection.tsx',
    'components/OtherDayMatches.tsx',
    'components/ClashCards.tsx',
    'components/NowSurface.tsx',
    'app/crew-compare.tsx',
    'app/crew-plan.tsx',
    'components/crew/CrewTopPicksCard.tsx',
  ])('%s gives a screen reader an Open artist action on the row that holds the name', (file) => {
    expect(read(file)).toContain('artistOpenActions(');
  });

  it('the set screen mounts its own artist host because it is a native form sheet', () => {
    expect(read('app/set/[setId].tsx')).toContain('<ArtistSheetHost inSetSheet />');
  });
});
