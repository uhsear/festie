import { describe, it, expect } from 'vitest';
import { indexCrewDays, memberDayChips, myDaysPayload } from '@festie/shared/utils';
import type { FestivalDay } from '@festie/shared/types';
import { read } from './read-source';


const day = (i: number, date: string, label?: string): FestivalDay => ({
  id: `d${i}`,
  festivalId: 'f1',
  date,
  label,
  dayIndex: i,
  createdAt: '',
  updatedAt: '',
});
const days = [day(0, '2026-11-06'), day(1, '2026-11-07'), day(2, '2026-11-08')];

describe('t43 member day chips', () => {
  const index = indexCrewDays([
    { userId: 'u1', dayIndex: 0, answer: 'going' },
    { userId: 'u1', dayIndex: 1, answer: 'maybe' },
    { userId: 'u1', dayIndex: 2, answer: 'no' },
  ]);

  it('builds the chips and the accessible name parts', () => {
    const { chips, a11y } = memberDayChips(index, 'u1', days);
    expect(chips.map((c) => c.label)).toEqual(['Fri', 'Sat?', 'Sun']);
    expect(a11y).toBe('going Friday; maybe Saturday; not going Sunday');
  });

  it('shows no chips for a member with no answers', () => {
    expect(memberDayChips(index, 'u2', days)).toEqual({ chips: [], a11y: null });
  });

  it('tapping the selected answer clears it', () => {
    expect(myDaysPayload(index, 'u1', 1, null).days.map((d) => d.dayIndex)).toEqual([0, 2]);
  });
});

describe('t43 mobile wiring', () => {
  it('CrewMyDays offers the three answers and the group name', () => {
    const src = read('components/CrewMyDays.tsx');
    for (const needle of ["'Going'", "'Maybe'", "'Not going'", 'Which days are you going?', ': are you going?', "Couldn't save your days. Try again."]) {
      expect(src).toContain(needle);
    }
    // The date reads as on the Lineup day tabs, and a label that already holds its date keeps the day number.
    expect(src).toContain('chip.date ?? (Number(day.date?.slice(8, 10)) || null)');
  });

  it('says went, not going, once the festival has ended', () => {
    const src = read('components/crew/CrewMembersTab.tsx');
    expect(src).toContain('const ended = useFestivalEnded(crew);');
    expect(src).toContain('memberDayChips(daysIndex, item.userId, memberDays, ended).a11y');
  });

  it('the member row labels the days from the shared helper, and MemberDayChips adds no second label', () => {
    const row = read('components/crew/CrewMembersTab.tsx');
    expect(row).toMatch(/style=\{styles\.memberInfo\} accessible accessibilityLabel=\{rowLabel\}/);
    const src = read('components/MemberDayChips.tsx');
    expect(src).not.toContain('accessib');
    expect(src).not.toContain('${name}');
    expect(src).not.toContain('name: string');
    expect(src).toContain('memberDaysLine(');
    expect(src).not.toContain('accent.aqua');
  });

  it('meeting points show the button, count and store call', () => {
    const src = read('components/CrewMeetingPoints.tsx');
    expect(src).toContain("`I'll be there: ${point.label}`");
    expect(src).toContain("accessibilityLabel={`I'll be there: ${point.label}`}");
    expect(src).toContain('{comingCount} coming');
    expect(src).toContain('setMeetingPointComing(crewId, point.id, currentUserId, coming)');
  });

  it('crew screen and compare mount the new pieces', () => {
    const crew = read('app/(tabs)/crew.tsx');
    expect(crew).toContain('<CrewMyDays');
    expect(crew).toContain('<MemberDayChips');
    const compare = read('app/crew-compare.tsx');
    expect(compare).toContain('Not there ');
    expect(compare).toContain('notThere');
  });
});
