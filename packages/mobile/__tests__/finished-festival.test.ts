import { describe, expect, it } from 'vitest';
import { read } from './read-source';

// Mobile vitest has no RN renderer, so these read the sources.
describe('a festival that is over, before it is archived', () => {
  it('counts no open poll on the Crew tab badge', () => {
    const src = read('app/(tabs)/_layout.tsx');
    expect(src).toContain('const crewEnded = useFestivalEnded(useCrewStore((s) => s.activeCrew));');
    expect(src).toContain('polls: crewEnded ? [] : polls,');
  });

  it('offers no packing starter lists', () => {
    const src = read('components/CrewPacking.tsx');
    expect(src).toContain('const ended = useFestivalEnded(activeCrew);');
    expect(src).toMatch(/visibleItems\.length === 0 && ended \? \(\s*<Text style=\{styles\.templateHint\}>Nothing on the list\.<\/Text>/);
  });

  it('starts a new ride on the way home', () => {
    const src = read('components/CrewRides.tsx');
    expect(src).toContain('const ended = useFestivalEnded(activeCrew);');
    expect(src).toContain("direction: ended ? 'home' : 'to_festival'");
  });

  it('says so when a past crew plan has nothing to show, with the way to the Wrap', () => {
    expect(read('app/crew-plan.tsx')).toMatch(
      /hub\.isPast && !showMeetUp && !showHomeBase && hub\.memberCount < 2 && hub\.whereabouts\.length === 0 \? \(\s*<>\s*<Text style=\{styles\.emptyLine\}>Nothing was planned here\.<\/Text>\s*<Button label=\{COPY\.wrap\.open\}/,
    );
  });

  it('speaks of the past in the set sheet and offers no reminders', () => {
    const src = read('app/set/[setId].tsx');
    expect(src).toContain('const over = useFestivalEnded();');
    expect(src).toContain('total: othersTotal, over });');
    expect(src).toContain('{over ? GUEST_PROMPT_COPY.setSheetOver : GUEST_PROMPT_COPY.setSheet}');
  });

  it('offers a guest no planning with a crew', () => {
    expect(read('components/GuestPicksBanner.tsx')).toContain('{ended ? bodyOver : body}');
  });

  it('promises no later sets to rate or pick', () => {
    expect(read('app/rate.tsx')).toContain("over ? 'Add the sets you saw.'");
    expect(read('app/caught.tsx')).toMatch(/isWrapUnlocked\(data\.festival\)\s*\? 'Add a set you caught\.'/);
  });

  it('drops the switch for sets still to come from the schedule image', () => {
    expect(read('app/picks-image.tsx')).toMatch(/\{needsPicks && !ended\s*\? switchRow\('Only sets still to come'/);
  });
});
