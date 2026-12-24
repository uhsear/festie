import { describe, it, expect } from 'vitest';
import {
  formatMeetWhen,
  pickActiveMeetingPoint,
  buildSlots,
  CREW_PLAN_SLOTS,
  crewScreenStatus,
  crewProfilesFor,
  groupSlotPicks,
  buildCrewMix,
  findFreeTogether,
  assignCrewColors,
  crewPlanTitle,
  crewPickCountLabel,
  CREW_TOP_PICKS_TITLE,
  compareAloneCopy,
  formatGapLength,
  crewOwnerInfo,
  isCrewOwner,
  memberIsOwner,
  crewFestivalName,
  memberSummary,
  crewForFestival,
  mapCrewHintCopy,
  slotHeading,
} from './crewPlan';
import { createDateInLocalFrame, getSetTimeBounds } from './setStatus';
import type { Crew, CrewMeetingPoint, Festival, FestivalDay, FestivalSet, Profile } from '../types/domain';

// ── Fixture helpers ────────────────────────────────────────────────────────
const mp = (over: Partial<CrewMeetingPoint>): CrewMeetingPoint =>
  ({
    id: 'mp',
    crew_id: 'c1',
    created_by: 'u1',
    label: 'Big tree',
    location: 'North field',
    type: 'custom',
    meet_at: null,
    stage_reference: null,
    ...over,
  }) as CrewMeetingPoint;

const day: FestivalDay = { date: '2026-09-04' } as FestivalDay;
// Device-local epoch-ms for a wall-clock time on the fixture day.
const at = (hh: number, mm = 0) => createDateInLocalFrame(day.date, hh, mm).getTime();

const set = (id: string, startTime: string, endTime: string): FestivalSet =>
  ({ id, stageId: 's1', dayIndex: 0, startTime, endTime } as unknown as FestivalSet);

const profile = (id: string, name: string, picks: Record<string, string>): Profile =>
  ({ id, userId: id, festivalId: 'f1', name, picks, notes: {}, updatedAt: '' } as unknown as Profile);

describe('pickActiveMeetingPoint', () => {
  const nowMs = at(12, 0);

  it('returns null for no points', () => {
    expect(pickActiveMeetingPoint([], [day], nowMs)).toBeNull();
  });

  it('ignores inactive points', () => {
    const p = mp({ id: 'a', active: false, meet_at: new Date(at(15)).toISOString() } as Partial<CrewMeetingPoint>);
    expect(pickActiveMeetingPoint([p], [day], nowMs)).toBeNull();
  });

  it('picks the soonest future-or-now timed point', () => {
    const later = mp({ id: 'later', active: true, meet_at: new Date(at(18)).toISOString() } as Partial<CrewMeetingPoint>);
    const soon = mp({ id: 'soon', active: true, meet_at: new Date(at(13)).toISOString() } as Partial<CrewMeetingPoint>);
    const past = mp({ id: 'past', active: true, meet_at: new Date(at(9)).toISOString() } as Partial<CrewMeetingPoint>);
    expect(pickActiveMeetingPoint([later, soon, past], [day], nowMs)?.id).toBe('soon');
  });

  it('falls back to an active untimed point when no future timed point exists', () => {
    const past = mp({ id: 'past', active: true, meet_at: new Date(at(9)).toISOString() } as Partial<CrewMeetingPoint>);
    const standing = mp({ id: 'standing', active: true, meet_at: null });
    expect(pickActiveMeetingPoint([past, standing], [day], nowMs)?.id).toBe('standing');
  });

  it('keeps a point for the 30-minute grace after it starts', () => {
    const justStarted = mp({ id: 'now', active: true, meet_at: new Date(at(11, 45)).toISOString() } as Partial<CrewMeetingPoint>);
    expect(pickActiveMeetingPoint([justStarted], [day], nowMs)?.id).toBe('now');
  });

  it('still picks a recurring point whose meet_at is on day 1 when it is day 2', () => {
    const day2: FestivalDay = { date: '2026-09-05' } as FestivalDay;
    const daily = mp({ id: 'daily', active: true, recurs_daily: true, meet_at: new Date(at(15)).toISOString() } as Partial<CrewMeetingPoint>);
    const day2Noon = createDateInLocalFrame(day2.date, 12, 0).getTime();
    expect(pickActiveMeetingPoint([daily], [day, day2], day2Noon)?.id).toBe('daily');
  });
});

describe('buildSlots', () => {
  const days = [day];
  const nowMs = at(12, 0);

  it('keeps only not-yet-ended sets and caps to the slot limit', () => {
    const sets = [
      set('past', '09:00', '10:00'), // ended before now → dropped
      set('a', '13:00', '14:00'),
      set('b', '15:00', '16:00'),
      set('c', '17:00', '18:00'),
      set('d', '19:00', '20:00'), // 4th distinct start → capped out (limit 3)
    ];
    const profiles = [
      profile('m1', 'Ann', { a: 'must', b: 'want-to-see', c: 'maybe', d: 'must' }),
    ];
    const slots = buildSlots(sets, days, profiles, nowMs);
    expect(slots).toHaveLength(CREW_PLAN_SLOTS);
    expect(slots.map((s) => s.startTime)).toEqual(['13:00', '15:00', '17:00']);
  });

  it('surfaces each member highest-priority pick, strongest first', () => {
    const sets = [set('a', '13:00', '14:00'), set('a2', '13:00', '14:00')];
    const profiles = [
      profile('m1', 'Ann', { a: 'maybe', a2: 'must' }), // best = must (a2)
      profile('m2', 'Bo', { a: 'want-to-see' }),
    ];
    const [slot] = buildSlots(sets, days, profiles, nowMs);
    expect(slot!.picks.map((p) => [p.memberName, p.priority])).toEqual([
      ['Ann', 'must'],
      ['Bo', 'want-to-see'],
    ]);
    expect(slot!.picks[0]!.set.id).toBe('a2');
  });

  it('treats a NULL priority row as want-to-see', () => {
    const sets = [set('a', '13:00', '14:00')];
    const profiles = [profile('m1', 'Ann', { a: null as never })];
    const [slot] = buildSlots(sets, days, profiles, nowMs);
    expect(slot!.picks[0]!.priority).toBe('want-to-see');
  });

  it('counts only start times the crew picked and skips sets already started', () => {
    const sets = [
      set('x1', '12:30', '13:30'), // unpicked
      set('x2', '12:45', '13:45'), // unpicked
      set('x3', '13:00', '14:00'), // unpicked
      set('live', '11:00', '13:00'), // started, picked
      set('mine', '19:00', '20:00'),
    ];
    const slots = buildSlots(sets, days, [profile('m1', 'Ann', { live: 'must', mine: 'must' })], nowMs);
    expect(slots.map((s) => s.startTime)).toEqual(['19:00']);
  });

  it('honors a custom slot limit', () => {
    const sets = [set('a', '13:00', '14:00'), set('b', '15:00', '16:00')];
    const profiles = [profile('m1', 'Ann', { a: 'must', b: 'must' })];
    expect(buildSlots(sets, days, profiles, nowMs, 1)).toHaveLength(1);
  });

  it('anchors slot starts in the festival zone when one is passed', () => {
    const sets = [set('a', '13:00', '14:00')];
    const profiles = [profile('m1', 'Ann', { a: 'must' })];
    const [slot] = buildSlots(sets, days, profiles, Date.UTC(2026, 8, 4, 12, 0), CREW_PLAN_SLOTS, 'America/New_York');
    expect(slot!.startMs).toBe(getSetTimeBounds(sets[0]!, days, 'America/New_York')!.startMs);
    expect(slot!.startMs).toBe(Date.UTC(2026, 8, 4, 17, 0)); // 13:00 EDT
  });
});

describe('crewScreenStatus', () => {
  const base = { hasActiveCrew: false, crewCount: 0, loading: false, error: null as string | null };
  it('covers every branch', () => {
    expect(crewScreenStatus({ ...base, hasActiveCrew: true, crewCount: 1 })).toBe('ready');
    expect(crewScreenStatus({ ...base, loading: true })).toBe('loading');
    expect(crewScreenStatus({ ...base, error: 'x' })).toBe('error');
    expect(crewScreenStatus(base)).toBe('none');
    expect(crewScreenStatus({ ...base, crewCount: 2, error: 'x' })).toBe('error');
    expect(crewScreenStatus({ ...base, crewCount: 2 })).toBe('loading');
  });
  it('reports joining when every crew is an offline-join placeholder, even after a failed select', () => {
    expect(crewScreenStatus({ ...base, crewCount: 1, joiningOnly: true })).toBe('joining');
    expect(crewScreenStatus({ ...base, crewCount: 1, joiningOnly: true, error: 'x' })).toBe('joining');
    expect(crewScreenStatus({ ...base, hasActiveCrew: true, crewCount: 1, joiningOnly: true })).toBe('ready');
  });
});

describe('crewProfilesFor', () => {
  it('dedupes by userId and lets myProfile win', () => {
    const a1 = profile('p1', 'Ann', {});
    const a2 = { ...profile('p1b', 'Ann dup', {}), userId: 'p1' } as Profile;
    const b = profile('p2', 'Bo', {});
    const mine = { ...profile('p2', 'Bo mine', {}), picks: { z: 'must' } } as unknown as Profile;
    const out = crewProfilesFor([a1, a2, b, profile('p3', 'Out', {})], ['p1', 'p2'], mine);
    expect(out.map((p) => p.name)).toEqual(['Ann', 'Bo mine']);
  });
});

describe('groupSlotPicks and memberSummary', () => {
  it('merges two members on one set and keeps the strongest priority', () => {
    const s = set('a', '13:00', '14:00');
    const g = groupSlotPicks([
      { memberId: 'm1', memberName: 'Ann', set: s, priority: 'maybe' },
      { memberId: 'm2', memberName: 'Bo', set: s, priority: 'must' },
    ]);
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ priority: 'must', names: ['Ann', 'Bo'], memberIds: ['m1', 'm2'] });
  });
  it('summarises names', () => {
    expect(memberSummary(['Ana', 'Ben', 'C', 'D', 'E'])).toBe('Ana, Ben +3');
    expect(memberSummary(['Ana'])).toBe('Ana');
  });
});

describe('buildCrewMix', () => {
  const days = [day];
  const sets = [set('a', '13:00', '14:00'), set('b', '15:00', '16:00'), set('c', '17:00', '18:00'), set('d', '09:00', '10:00')];
  it('ranks by count, then weight, drops ended sets and honours minCount', () => {
    const profiles = [
      profile('m1', 'Ann', { a: 'must', b: 'must', c: 'maybe', d: 'must' }),
      profile('m2', 'Bo', { a: 'maybe', b: 'must', c: 'maybe', d: 'must' }),
      profile('m3', 'Cy', { a: 'maybe' }),
    ];
    const all = buildCrewMix({ sets, days, profiles });
    // a has 3 pickers; d and b tie on weight 6 so start time orders d first; c has weight 2.
    expect(all.map((e) => e.set.id)).toEqual(['a', 'd', 'b', 'c']);
    expect(all[0]).toMatchObject({ count: 3, total: 3, topPriority: 'must' });
    expect(buildCrewMix({ sets, days, profiles, nowMs: at(12) }).map((e) => e.set.id)).toEqual(['a', 'b', 'c']);
    expect(buildCrewMix({ sets, days, profiles, minCount: 3 }).map((e) => e.set.id)).toEqual(['a']);
  });
  it('counts a legacy NULL priority as want-to-see, like buildSlots', () => {
    const profiles = [profile('m1', 'Ann', { a: null as never }), profile('m2', 'Bo', { a: 'must' })];
    const [entry] = buildCrewMix({ sets, days, profiles });
    expect(entry).toMatchObject({ count: 2, memberIds: ['m1', 'm2'], topPriority: 'must' });
  });
  it('with isAttending skips absent profiles and counts total per day', () => {
    const profiles = [
      profile('m1', 'Ann', { a: 'must' }),
      profile('m2', 'Bo', { a: 'must' }),
      profile('m3', 'Cy', { a: 'maybe' }),
    ];
    const [entry] = buildCrewMix({ sets, days, profiles, isAttending: (p) => p.id !== 'm3' });
    expect(entry).toMatchObject({ count: 2, total: 2, memberIds: ['m1', 'm2'] });
    const all = buildCrewMix({ sets, days, profiles, isAttending: () => true });
    expect(all[0]).toMatchObject({ count: 3, total: 3 });
  });
});

describe('findFreeTogether', () => {
  const days = [day];
  const sets = [set('a', '13:00', '14:00'), set('b', '15:00', '16:00'), set('c', '16:20', '17:00'), set('x', '20:00', '21:00')];
  const profiles = [profile('m1', 'Ann', { a: 'must', b: 'must' }), profile('m2', 'Bo', { c: 'maybe', x: 'must' })];
  it('finds a 60-minute gap and ignores a 20-minute gap', () => {
    const gaps = findFreeTogether({ sets, days, profiles, dayIndex: 0 });
    expect(gaps.map((g) => g.minutes)).toEqual([60, 180]);
    expect(gaps[0]!.startMs).toBe(at(14));
  });
  it('returns [] with no picks', () => {
    expect(findFreeTogether({ sets, days, profiles: [profile('m1', 'Ann', {})], dayIndex: 0 })).toEqual([]);
  });
  it('clips a gap at nowMs', () => {
    const gaps = findFreeTogether({ sets, days, profiles, dayIndex: 0, nowMs: at(14, 20) });
    expect(gaps[0]!.minutes).toBe(40);
    expect(gaps[0]!.startMs).toBe(at(14, 20));
    expect(findFreeTogether({ sets, days, profiles, dayIndex: 0, nowMs: at(14, 40) }).map((g) => g.minutes)).toEqual([180]);
  });
  it('handles a set after midnight in the festival zone', () => {
    const night = [set('n1', '22:00', '23:00'), set('n2', '01:00', '02:00')];
    const ps = [profile('m1', 'Ann', { n1: 'must', n2: 'must' })];
    const [gap] = findFreeTogether({ sets: night, days, profiles: ps, dayIndex: 0, timeZone: 'America/New_York' });
    expect(gap!.minutes).toBe(120);
    expect(gap!.startMs).toBe(Date.UTC(2026, 8, 5, 3, 0)); // 23:00 EDT
  });
});

describe('formatGapLength and assignCrewColors', () => {
  it('formats gaps', () => {
    expect(formatGapLength(45)).toBe('45 min');
    expect(formatGapLength(60)).toBe('1 h');
    expect(formatGapLength(75)).toBe('1 h 15 min');
  });
  it('gives distinct, stable colours', () => {
    const ids = Array.from({ length: 9 }, (_, i) => `id${i}`);
    const c = assignCrewColors(ids);
    expect(new Set(Object.values(c)).size).toBe(9);
    expect(assignCrewColors(ids)).toEqual(c);
  });
});

describe('isCrewOwner and memberIsOwner', () => {
  const crew = { owner: 'u1' };
  it('owns by crew owner id or by role row', () => {
    expect(isCrewOwner(crew, [], 'u1')).toBe(true);
    expect(isCrewOwner({ owner: 'u9' }, [{ userId: 'u2', role: 'owner' }], 'u2')).toBe(true);
    expect(isCrewOwner(crew, [{ userId: 'u2', role: 'member' }], 'u2')).toBe(false);
    expect(isCrewOwner(null, [], 'u2')).toBe(false);
  });
  it('flags owner rows by role or owner id', () => {
    expect(memberIsOwner({ userId: 'u2', role: 'owner' }, undefined)).toBe(true);
    expect(memberIsOwner({ userId: 'u1', role: 'member' }, 'u1')).toBe(true);
    expect(memberIsOwner({ userId: 'u2', role: 'member' }, 'u1')).toBe(false);
    expect(memberIsOwner({ userId: 'u2', role: 'member' }, undefined)).toBe(false);
  });
});

describe('crewOwnerInfo and crewFestivalName', () => {
  const crew = { id: 'c1', owner: 'u1', festivalId: 'f2', members: [] } as unknown as Crew;
  it('reads the owner', () => {
    const members = [{ userId: 'u1', username: 'sam', role: 'owner' }, { userId: 'u2', name: 'Bo' }];
    expect(crewOwnerInfo(crew, members as never, 'u2')).toEqual({ isOwner: false, ownerName: 'sam' });
    expect(crewOwnerInfo(crew, members as never, 'u1').isOwner).toBe(true);
    expect(crewOwnerInfo(crew, [], 'u2')).toEqual({ isOwner: false, ownerName: null });
  });
  it('falls back for the festival name', () => {
    const f = (id: string, name: string) => ({ id, name }) as Festival;
    expect(crewFestivalName(crew, [f('f2', 'Two')], f('f1', 'One'))).toBe('Two');
    expect(crewFestivalName(crew, [], f('f2', 'Cur'))).toBe('Cur');
    expect(crewFestivalName(crew, [], f('f1', 'One'))).toBeNull();
    expect(crewFestivalName({ festivalId: undefined }, [], f('f1', 'One'))).toBe('One');
    expect(crewFestivalName(null, [], null)).toBeNull();
  });
});

describe('formatMeetWhen', () => {
  // 2026-05-16T01:00Z is Fri 6:00 PM in Los Angeles but Sat 3:00 AM in Berlin.
  const iso = '2026-05-16T01:00:00Z';
  it('renders in the festival zone, independent of the device zone', () => {
    expect(formatMeetWhen(iso, 'America/Los_Angeles')).toMatch(/^Fri,? 6:00\sPM$/);
    expect(formatMeetWhen(iso, 'Europe/Berlin')).toMatch(/^Sat,? 3:00\sAM$/);
  });
  it('falls back to device-local without a zone and null when unparseable', () => {
    expect(formatMeetWhen(iso)).toBe(new Date(iso).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }));
    expect(formatMeetWhen('nope', 'Europe/Berlin')).toBeNull();
  });
});

describe('crewForFestival', () => {
  const a = { id: 'a', festivalId: 'fa' };
  const b = { id: 'b', festivalId: 'fb' };
  it('keeps the active crew when it fits the festival', () => {
    expect(crewForFestival([a, b], b, { id: 'fb' })).toBe(b);
  });
  it('finds the crew of the selected festival when another crew is active', () => {
    expect(crewForFestival([a, b], a, { id: 'fb' })).toBe(b);
  });
  it('skips an offline-join placeholder', () => {
    expect(crewForFestival([a, { ...b, _optimistic: true }], a, { id: 'fb' })).toBeNull();
  });
  it('returns null when no crew fits or no festival is selected', () => {
    expect(crewForFestival([a], a, { id: 'fb' })).toBeNull();
    expect(crewForFestival([a], a, null)).toBeNull();
  });
});

describe('mapCrewHintCopy', () => {
  it('names the other festival, else asks to join or sign in', () => {
    expect(mapCrewHintCopy(true, 'Wasteland')).toBe('Your crew is for Wasteland. Switch to it on the Lineup tab.');
    expect(mapCrewHintCopy(true, null)).toBe('Join a crew to see friends and meeting points here.');
    expect(mapCrewHintCopy(false, null)).toMatch(/^Sign in/);
  });
});

describe('compareAloneCopy', () => {
  const live = { id: 'live', name: 'Live Fest', startDate: '2000-01-01', endDate: '2999-01-01' } as never;
  const old = { id: 'old', name: 'Old Fest', startDate: '2001-01-01', endDate: '2001-01-02' } as never;
  it('asks to invite while the festival is not over', () => {
    const c = compareAloneCopy(live, null, [live, old], 'Live Fest');
    expect(c.title).toBe('Invite a crewmate to compare');
    expect(c.cta).toEqual({ kind: 'invite', label: 'Invite a crewmate' });
  });
  it('says nothing was compared for a past festival and offers the live one', () => {
    const c = compareAloneCopy(old, null, [live, old], 'Old Fest');
    expect(c.title).toBe('Nothing was compared at Old Fest');
    expect(c.cta).toEqual({ kind: 'open-festival', festivalId: 'live', label: 'Open Live Fest' });
  });
  it('offers nothing for a past festival with no other festival', () => {
    expect(compareAloneCopy(old, null, [old], 'Old Fest').cta).toBeNull();
  });
});

describe('crew pick wording', () => {
  it('counts pickers without a denominator and never claims they are going', () => {
    expect(crewPickCountLabel(3, 'picked')).toBe('3 of you picked it');
    expect(crewPickCountLabel(3, 'want')).toBe('3 of you want this');
  });

  it('titles the after-festival card by what it lists', () => {
    expect(CREW_TOP_PICKS_TITLE).toBe("Your crew's top picks");
  });
});

describe('crewPlanTitle', () => {
  it('uses the typographic apostrophe', () => {
    expect(crewPlanTitle('Night Owls')).toBe('Night Owls\u2019s plan');
  });
});

describe('slotHeading', () => {
  const days = [
    { dayIndex: 0, label: 'Fri' },
    { dayIndex: 1, label: 'Sat' },
  ];
  const group = (dayIndex?: number) => ({ set: { dayIndex } });

  it('prefixes the day so slots on different days read differently', () => {
    expect(slotHeading({ startTime: '13:00', groups: [group(1)] }, days)).toBe('Sat · 1:00 PM');
    expect(slotHeading({ startTime: '23:30', groups: [group(0)] }, days)).toBe('Fri · 11:30 PM');
  });

  it('falls back to the time alone, or Soon without a start time', () => {
    expect(slotHeading({ startTime: '13:00', groups: [group(undefined)] }, days)).toBe('1:00 PM');
    expect(slotHeading({ startTime: '13:00', groups: [group(5)] }, days)).toBe('1:00 PM');
    expect(slotHeading({ startTime: '', groups: [group(1)] }, days)).toBe('Soon');
  });
});
