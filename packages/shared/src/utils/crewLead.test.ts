import { describe, expect, it } from 'vitest';
import { makeFestivalSet } from '../test-fixtures/festivalSet';
import type {
  CrewExpense,
  CrewMeetingPoint,
  CrewPoll,
  CrewSettlement,
  CrewSettlementPlan,
  FestivalDay,
  Priority,
  Profile,
  SosEntry,
} from '../types/domain';
import {
  findLead,
  moneyLead,
  nextSetLead,
  planLead,
  sosOrder,
  walkMinutesTo,
  type FindLeadInput,
  type MoneyLeadInput,
  type PlanLeadInput,
} from './crewLead';

const TZ = 'America/New_York';
/** 7:11 PM in New York on the first of three festival days. */
const NOW = Date.parse('2027-04-10T23:11:00Z');
const MIN = 60_000;
const at = (ms: number) => new Date(NOW + ms).toISOString();
const days = ['2027-04-10', '2027-04-11', '2027-04-12'].map(
  (date, dayIndex) => ({ id: date, date, label: '', dayIndex }) as unknown as FestivalDay,
);

const point = (id: string, over: Partial<CrewMeetingPoint> = {}): CrewMeetingPoint => ({
  id, crew_id: 'c1', created_by: 'u1', label: id, location: '', type: 'during', meet_at: null, stage_reference: null,
  latitude: 28.5, longitude: -81.4, active: true, created_at: at(-MIN), ...over,
});
const sos = (userId: string, agoMs: number, over: Partial<SosEntry> = {}): SosEntry => ({
  crewId: 'c1', userId, username: userId, raisedAt: at(-agoMs), position: { lat: 28.5, lng: -81.4, capturedAt: at(-agoMs) }, ...over,
});

const FIND: FindLeadInput = {
  sos: [], selfUserId: 'me', checkin: null, ended: false, hasWrap: false, memberCount: 4, meetingPoints: [], days, timeZone: TZ,
  viewer: { coord: null, at: null }, nowMs: NOW,
};
const find = (over: Partial<FindLeadInput> = {}) => findLead({ ...FIND, ...over });
const timed = point('wheel', { meet_at: at(49 * MIN) });
const emergency = point('gate', { type: 'emergency' });
/** About 334 m north of the points: 5 minutes. */
const near = { coord: { latitude: 28.503, longitude: -81.4 }, at: NOW - MIN };

describe('findLead', () => {
  it('goes through the eight cases in order: each one wins over all that follow', () => {
    const everything: Partial<FindLeadInput> = {
      sos: [sos('casey', MIN)], checkin: { dueAt: at(24 * MIN) }, ended: true, memberCount: 1, meetingPoints: [timed, emergency],
    };
    // Eleven and a half days before the first day.
    const early = Date.parse('2027-03-29T16:00:00Z');
    expect(find(everything).kind).toBe('sos');
    expect(find({ ...everything, sos: [] }).kind).toBe('timer');
    expect(find({ ...everything, sos: [], checkin: null, nowMs: early }).kind).toBe('over');
    expect(find({ ...everything, sos: [], checkin: null, ended: false, nowMs: early }).kind).toBe('before');
    expect(find({ ...everything, sos: [], checkin: null, ended: false }).kind).toBe('solo');
    expect(find({ meetingPoints: [emergency, timed] }).kind).toBe('meet');
    expect(find({ meetingPoints: [emergency] }).kind).toBe('emergency');
    expect(find()).toEqual({ kind: 'none', figure: null, unit: null, main: 'add-point' });
  });

  describe('SOS', () => {
    it('leads with the newest friend, and keeps the timed point as a row', () => {
      const lead = find({ sos: [sos('sam', 9 * MIN), sos('casey', MIN)], meetingPoints: [timed] });
      expect(lead).toMatchObject({ kind: 'sos', main: 'guide', figure: null, sos: { userId: 'casey' }, alsoRow: { id: 'wheel' } });
    });
    it('puts a friend before you, also when yours is newer', () => {
      const calls = [sos('me', 0), sos('casey', 5 * MIN), sos('sam', 2 * MIN)];
      expect(sosOrder(calls, 'me').map((e) => e.userId)).toEqual(['sam', 'casey', 'me']);
      expect(find({ sos: calls })).toMatchObject({ main: 'guide', sos: { userId: 'sam' } });
    });
    it('offers "I\'m safe" when only yours is out', () => {
      expect(find({ sos: [sos('me', MIN)] })).toMatchObject({ main: 'safe', sos: { userId: 'me' }, alsoRow: null });
    });
    it('never guides to a call without a usable position', () => {
      const lost = sos('casey', MIN, { position: undefined });
      const broken = sos('casey', MIN, { position: { lat: NaN, lng: -81.4, capturedAt: at(0) } });
      expect(find({ sos: [lost] })).toMatchObject({ kind: 'sos', main: null, sos: { userId: 'casey' } });
      expect(find({ sos: [broken] }).main).toBeNull();
      // The filled button goes to the next friend who has one, then to you.
      expect(find({ sos: [lost, sos('sam', 9 * MIN)] })).toMatchObject({ main: 'guide', sos: { userId: 'sam' } });
      expect(find({ sos: [lost, sos('me', MIN)] })).toMatchObject({ main: 'safe', sos: { userId: 'me' } });
    });
  });

  describe('check-in timer', () => {
    it('counts down and keeps the timed point as a row, but not a spot without a time', () => {
      expect(find({ checkin: { dueAt: at(24 * MIN) }, meetingPoints: [timed] })).toEqual({
        kind: 'timer', main: 'ok', figure: '24 min left', unit: null, atMs: NOW + 24 * MIN, alsoRow: timed,
      });
      expect(find({ checkin: { dueAt: at(MIN) }, meetingPoints: [emergency] }).alsoRow).toBeNull();
    });
    it('keeps "I\'m OK" when the time is over', () => {
      expect(find({ checkin: { dueAt: at(-MIN) } })).toMatchObject({ kind: 'timer', main: 'ok', figure: null });
    });
  });

  it('offers the wrap after the festival only when there is one', () => {
    expect(find({ ended: true, meetingPoints: [timed] })).toEqual({ kind: 'over', main: null, figure: null, unit: null });
    expect(find({ ended: true, hasWrap: true }).main).toBe('wrap');
  });

  describe('before the festival', () => {
    it('counts whole dates in the festival zone', () => {
      expect(find({ nowMs: Date.parse('2027-03-29T16:00:00Z') })).toMatchObject({ kind: 'before', figure: 'in 12 days', unit: 'Sat, Apr 10', main: 'add-point' });
      // 11 PM on Mar 29 in New York, already Mar 30 in London.
      expect(find({ nowMs: Date.parse('2027-03-30T03:00:00Z') }).figure).toBe('in 12 days');
      expect(find({ nowMs: Date.parse('2027-03-30T03:00:00Z'), timeZone: 'Europe/London' }).figure).toBe('in 11 days');
    });
    it('stops 24 hours before the first day', () => {
      const midnight = Date.parse('2027-04-10T04:00:00Z');
      expect(find({ nowMs: midnight - 24 * 60 * MIN - 1 })).toMatchObject({ kind: 'before', figure: 'in 2 days' });
      expect(find({ nowMs: midnight - 24 * 60 * MIN }).kind).toBe('none');
    });
    it('says nothing without days', () => {
      expect(find({ days: [] }).kind).toBe('none');
    });
  });

  it('reads one member as "only you", and a list that has not loaded as not known', () => {
    expect(find({ memberCount: 1 })).toMatchObject({ kind: 'solo', main: 'share-invite' });
    expect(find({ memberCount: 0 }).kind).toBe('none');
  });

  describe('timed point', () => {
    it('gives the clock, the countdown and the walk', () => {
      expect(find({ meetingPoints: [timed], viewer: near })).toEqual({
        kind: 'meet', main: 'guide', figure: '8:00 PM', unit: 'in 49 min, 5 min walk', point: timed, atMs: NOW + 49 * MIN,
      });
    });
    it('leaves the walk out while your own position is unknown, old or too far, and still guides', () => {
      const old = { ...near, at: NOW - 6 * MIN };
      const far = { coord: { latitude: 40, longitude: -81.4 }, at: NOW };
      for (const viewer of [FIND.viewer, old, far]) expect(find({ meetingPoints: [timed], viewer })).toMatchObject({ unit: 'in 49 min', main: 'guide' });
    });
    it('offers "I\'ll be there" for a point that is not on the map', () => {
      const words = point('words', { meet_at: at(5 * MIN), latitude: null, longitude: null });
      expect(find({ meetingPoints: [words], viewer: near })).toMatchObject({ main: 'coming', unit: 'in 5 min' });
    });
    it('is "now" from the minute it starts until 30 minutes later', () => {
      const from = (ms: number) => find({ meetingPoints: [point('p', { meet_at: at(-ms) })] });
      expect(from(-1).unit).toBe('in 1 min');
      expect(from(0).unit).toBe('now');
      expect(from(30 * MIN)).toMatchObject({ kind: 'meet', unit: 'now' });
      expect(from(30 * MIN + 1).kind).toBe('none');
    });
    it('rounds down, as every "in N min" does', () => {
      expect(find({ meetingPoints: [point('p', { meet_at: at(20 * MIN - 1) })] }).unit).toBe('in 19 min');
    });
    it('picks the soonest, and skips a removed or expired one', () => {
      const points = [
        point('late', { meet_at: at(90 * MIN) }),
        point('gone', { meet_at: at(MIN), active: false }),
        point('expired', { meet_at: at(2 * MIN), expires_at: at(-1) }),
        point('soon', { meet_at: at(20 * MIN) }),
      ];
      expect(find({ meetingPoints: points }).point?.id).toBe('soon');
    });
    it('shows a point after midnight as a clock, and one tomorrow evening with its day', () => {
      // 00:30 on Apr 11, in the same night. Then 8 PM on Apr 11.
      expect(find({ meetingPoints: [point('p', { meet_at: '2027-04-11T04:30:00Z' })] })).toMatchObject({ figure: '12:30 AM', unit: 'in 5 h 19 min' });
      expect(find({ meetingPoints: [point('p', { meet_at: '2027-04-12T00:00:00Z' })] })).toMatchObject({ figure: 'Sun 8:00 PM', unit: null });
    });
    it('rolls a daily point to the next festival day in the festival zone', () => {
      const daily = point('camp', { meet_at: '2027-04-10T17:00:00Z', recurs_daily: true });
      expect(find({ meetingPoints: [daily] })).toMatchObject({ kind: 'meet', atMs: Date.parse('2027-04-11T17:00:00Z'), figure: 'Sun 1:00 PM' });
      expect(find({ meetingPoints: [daily], nowMs: Date.parse('2027-04-13T01:00:00Z') }).kind).toBe('none');
    });
    it('reads the clock in another zone', () => {
      expect(find({ meetingPoints: [timed], timeZone: 'America/Los_Angeles' }).figure).toBe('5:00 PM');
    });
  });

  describe('emergency spot', () => {
    it('leads with the walk, or with no figure when it is unknown', () => {
      expect(find({ meetingPoints: [emergency], viewer: near })).toEqual({
        kind: 'emergency', main: 'guide', figure: '5 min walk', unit: null, point: emergency,
      });
      expect(find({ meetingPoints: [emergency] })).toMatchObject({ figure: null, main: 'guide' });
      expect(find({ meetingPoints: [point('gate', { type: 'emergency', latitude: null })] }).main).toBe('add-point');
    });
    it('gives everybody the same one, not the nearest', () => {
      const newer = point('newer', { type: 'emergency', latitude: 28.6, created_at: at(0) });
      expect(find({ meetingPoints: [newer, emergency], viewer: near }).point?.id).toBe('newer');
    });
    it('does not take a plain point without a time for one', () => {
      expect(find({ meetingPoints: [point('tree')] }).kind).toBe('none');
    });
  });
});

describe('walkMinutesTo', () => {
  it('is never 0', () => {
    expect(walkMinutesTo({ coord: near.coord, at: NOW }, near.coord, NOW)).toBe(1);
    expect(walkMinutesTo(near, null, NOW)).toBeNull();
  });
});

const poll = (id: string, over: Partial<CrewPoll> = {}): CrewPoll => ({
  id, crew_id: 'c1', created_by: 'casey', question: id, options: ['a', 'b'], votes: [], closes_at: null, closed: false, created_at: at(-60 * MIN), ...over,
});
const profile = (userId: string, picks: Record<string, Priority>): Profile => ({
  id: `p-${userId}`, userId, festivalId: 'fest-1', name: userId, picks, notes: {}, updatedAt: at(0),
});
const set = (id: string, dayIndex: number, startTime: string, endTime: string) =>
  makeFestivalSet({ id, dayIndex, date: days[dayIndex]!.date, startTime, endTime });
const PLAN: PlanLeadInput = {
  polls: [], profiles: [], days, timeZone: TZ, selfUserId: 'me', blockedUserIds: [], ended: false, nowMs: NOW,
  sets: [set('past', 0, '18:00', '19:00'), set('next', 0, '19:30', '21:00'), set('rival', 0, '19:30', '20:30'), set('night', 0, '00:30', '02:00'), set('tomorrow', 1, '19:30', '21:00')],
};
const plan = (over: Partial<PlanLeadInput> = {}) => planLead({ ...PLAN, ...over });

describe('planLead', () => {
  it('leads with the poll that ends first, else the oldest', () => {
    const old = poll('old', { created_at: at(-9 * 60 * MIN) });
    const young = poll('young');
    const soon = poll('soon', { closes_at: at(3 * MIN), created_at: at(0) });
    expect(plan({ polls: [young, poll('later', { closes_at: at(90 * MIN) }), soon, old] })).toMatchObject({
      kind: 'poll', poll: { id: 'soon' }, endsAtMs: NOW + 3 * MIN, main: null,
    });
    expect(plan({ polls: [young, old] })).toMatchObject({ poll: { id: 'old' }, endsAtMs: null });
  });
  it('counts a person with two answers once', () => {
    const votes = [{ option: 0, user_id: 'sam' }, { option: 1, user_id: 'sam' }, { option: 1, user_id: 'casey' }];
    expect(plan({ polls: [poll('p', { votes, multi_answer: true })] })).toMatchObject({ voted: 2 });
  });
  it('skips polls that do not wait for you', () => {
    const polls = [
      poll('answered', { votes: [{ option: 0, user_id: 'me' }] }),
      poll('over', { closes_at: at(0) }),
      poll('closed', { closed: true }),
      poll('unsent', { _optimistic: true }),
      poll('blocked', { created_by: 'troll' }),
      { ...poll('sending'), _inFlight: true },
    ];
    expect(plan({ polls, blockedUserIds: ['troll'] }).kind).toBe('ask');
  });
  it('puts a waiting poll before the next set, and the set before asking', () => {
    const profiles = [profile('casey', { next: 'must' })];
    expect(plan({ profiles, polls: [poll('p')] }).kind).toBe('poll');
    expect(plan({ profiles }).kind).toBe('set');
    expect(plan()).toEqual({ kind: 'ask', main: 'ask' });
  });
  it('has no "Ask" button at the limit of open polls', () => {
    const polls = ['a', 'b', 'c'].map((id) => poll(id, { votes: [{ option: 0, user_id: 'me' }] }));
    expect(plan({ polls })).toEqual({ kind: 'ask', main: null });
    expect(plan({ polls: polls.slice(1) }).main).toBe('ask');
  });
  it('has no lead once the festival is over or read-only', () => {
    const profiles = [profile('casey', { next: 'must' })];
    expect(plan({ polls: [poll('p')], profiles, ended: true })).toEqual({ kind: 'none', main: null });
    expect(nextSetLead({ ...PLAN, profiles, ended: true })).toBeNull();
  });
});

describe('nextSetLead', () => {
  const next = (picks: Record<string, Record<string, Priority>>, over: Partial<PlanLeadInput> = {}) =>
    nextSetLead({ ...PLAN, profiles: Object.entries(picks).map(([id, p]) => profile(id, p)), ...over });

  it('gives the next set that a crewmate picked', () => {
    expect(next({ casey: { next: 'must', past: 'must' }, sam: { next: 'maybe' } })).toMatchObject({
      set: { id: 'next' }, names: ['casey', 'sam'], figure: 'in 19 min', startMs: NOW + 19 * MIN, endMs: NOW + 109 * MIN, mine: false, main: 'add-pick',
    });
  });
  it('says when it starts in the words of Now & Next', () => {
    const figure = (msAfter: number) => next({ casey: { next: 'must' } }, { nowMs: NOW + msAfter })?.figure;
    expect(figure(1)).toBe('in 18 min');
    expect(figure(18 * MIN)).toBe('in 1 min');
    expect(figure(18 * MIN + 1)).toBe('starting now');
  });
  it('has no button when you picked it too, and does not count you', () => {
    expect(next({ me: { next: 'must' }, casey: { next: 'maybe' } })).toMatchObject({ names: ['casey'], mine: true, main: null });
    expect(next({ me: { next: 'must' } })).toBeNull();
  });
  it('takes the set most of them picked when two start together', () => {
    expect(next({ casey: { rival: 'must' }, sam: { next: 'maybe' }, jordan: { next: 'maybe' } })).toMatchObject({ set: { id: 'next' } });
  });
  it('counts a set after midnight as today, and tomorrow evening not', () => {
    expect(next({ casey: { night: 'must', tomorrow: 'must' } })).toMatchObject({ set: { id: 'night' }, figure: 'in 5 h 19 min' });
    expect(next({ casey: { tomorrow: 'must' } })).toBeNull();
  });
  it('leaves blocked people out', () => {
    expect(next({ troll: { next: 'must' } }, { blockedUserIds: ['troll'] })).toBeNull();
    expect(next({ troll: { next: 'must' }, casey: { next: 'must' } }, { blockedUserIds: ['troll'] })?.names).toEqual(['casey']);
  });
  it('follows the festival zone', () => {
    // 7:30 PM in Los Angeles is three hours later.
    expect(next({ casey: { next: 'must' } }, { timeZone: 'America/Los_Angeles' })?.figure).toBe('in 3 h 19 min');
  });
  it('has nothing on a day without a festival, or without the festival', () => {
    expect(next({ casey: { next: 'must' } }, { nowMs: NOW - 5 * 24 * 60 * MIN })).toBeNull();
    expect(next({ casey: { next: 'must' } }, { days: [], sets: [] })).toBeNull();
  });
});

const settlement = (from: string, to: string, amountCents: number, handles: Partial<CrewSettlement['payeeHandles']> = {}): CrewSettlement => ({
  fromUserId: from, fromName: from, toUserId: to, toName: to, amountCents, amount: amountCents / 100,
  payeeHandles: { venmo: null, cashapp: null, paypal: null, ...handles },
});
const payment = (from: string, to: string, amount: string, over: Partial<CrewExpense> = {}): CrewExpense => ({
  id: `${from}-${to}-${amount}`, crew_id: 'c1', paid_by: from, paid_by_name: from, description: '', amount, split_with: [to], category: 'settlement', created_at: at(0), ...over,
});
const planOf = (mine: number, settlements: CrewSettlement[] = [], currency?: string): CrewSettlementPlan => ({
  balances: [{ userId: 'me', username: 'me', balance: mine }, ...['sam', 'casey'].map((id) => ({ userId: id, username: id, balance: 0 }))],
  settlements,
  currency,
});
const money = (settle: CrewSettlementPlan, over: Partial<MoneyLeadInput> = {}) =>
  moneyLead({ plan: settle, payments: [], selfUserId: 'me', readOnly: false, ...over });

describe('moneyLead', () => {
  const toSam = settlement('me', 'sam', 7632, { venmo: 'sam-v' });

  it('leads with the one person you owe, and the first way to pay', () => {
    expect(money(planOf(-76.32, [toSam, settlement('casey', 'sam', 100)]))).toEqual({
      kind: 'owe', cents: 7632, figure: '$76.32', person: { userId: 'sam', name: 'sam' }, settlements: [toSam], payments: [], main: 'pay', readOnly: false,
    });
  });
  it('fills "I\'ve paid" when no pay link works, also because of the currency', () => {
    expect(money(planOf(-1, [settlement('me', 'sam', 100)])).main).toBe('paid');
    expect(money(planOf(-76.32, [toSam], 'EUR'))).toMatchObject({ main: 'paid', figure: '€76.32' });
    expect(money(planOf(-76.32, [settlement('me', 'sam', 7632, { paypal: 'samp' })], 'EUR')).main).toBe('pay');
  });
  it('gives the sum and no button for two people', () => {
    expect(money(planOf(-80.35, [toSam, settlement('me', 'casey', 403)]))).toMatchObject({ kind: 'owe', cents: 8035, figure: '$80.35', person: null, main: null });
  });
  it('adds in whole cents', () => {
    const parts = [settlement('me', 'sam', 10), settlement('me', 'casey', 20)];
    expect(money(planOf(-0.3, parts))).toMatchObject({ cents: 30, figure: '$0.30' });
  });

  it('waits when every payment is sent and not confirmed', () => {
    const sent = payment('me', 'sam', '76.32');
    expect(money(planOf(0), { payments: [sent] })).toMatchObject({ kind: 'waiting', figure: '$76.32', person: { userId: 'sam' }, payments: [sent], main: null });
    expect(money(planOf(0), { payments: [sent, payment('me', 'casey', '0.10')] })).toMatchObject({ kind: 'waiting', cents: 7642, person: null });
  });
  it('does not ask again for a payment that is saved on this device', () => {
    const unsent = payment('me', 'sam', '76.32', { _optimistic: true });
    expect(money(planOf(-76.32, [toSam]), { payments: [unsent] })).toMatchObject({ kind: 'waiting', cents: 7632, main: null });
    // The other person is still open.
    expect(money(planOf(-80, [toSam, settlement('me', 'casey', 368)]), { payments: [unsent] })).toMatchObject({ kind: 'owe', cents: 368, person: { userId: 'casey' }, main: 'paid' });
  });
  it('is not "settled up" while they say it has not arrived', () => {
    expect(money(planOf(0), { payments: [payment('me', 'sam', '5', { disputed_at: at(0) })] }).kind).toBe('waiting');
  });
  it('waits for nobody once it is confirmed, for a payment to you, for an expense, or for someone who left', () => {
    const payments = [
      payment('me', 'sam', '5', { confirmed_at: at(0) }),
      payment('casey', 'me', '5'),
      payment('me', 'sam', '5', { category: 'food' }),
      payment('me', 'gone', '5'),
    ];
    expect(money(planOf(0), { payments }).kind).toBe('even');
  });

  it('says what you are owed, and treats a cent as even', () => {
    expect(money(planOf(158.16, [settlement('sam', 'me', 15816)]))).toMatchObject({ kind: 'owed', cents: 15816, figure: '$158.16', person: null, main: 'add-expense' });
    for (const balance of [0, 0.01, -0.01]) expect(money(planOf(balance))).toMatchObject({ kind: 'even', cents: 0, figure: null, main: 'add-expense' });
    expect(moneyLead({ plan: { balances: [], settlements: [] }, payments: [], selfUserId: 'me', readOnly: false }).kind).toBe('even');
  });
  it('keeps the answer and drops the button when read-only', () => {
    expect(money(planOf(-76.32, [toSam]), { readOnly: true })).toMatchObject({ kind: 'owe', figure: '$76.32', main: null, readOnly: true });
    expect(money(planOf(5), { readOnly: true })).toMatchObject({ kind: 'owed', main: null });
    expect(money(planOf(0), { readOnly: true })).toMatchObject({ kind: 'even', main: null });
  });
});
