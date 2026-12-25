import { describe, expect, it } from 'vitest';
import type { CrewMemberStatus, PeerLocation, SosEntry } from '../types/domain';
import { crewPeople, type CrewPeopleInput } from './crewPeople';

const NOW = Date.parse('2027-04-11T01:00:00Z');
const MIN = 60_000;
const ago = (ms: number) => new Date(NOW - ms).toISOString();

const member = (userId: string) => ({ userId, username: userId });
const many = (n: number) => ['me', ...Array.from({ length: n - 1 }, (_, k) => `u${String(k + 1).padStart(2, '0')}`)].map(member);
/** 0.001 degree of latitude is about 111 m, a walk of 2 minutes. */
const peer = (userId: string, lat: number, ageMs = 5_000, over: Partial<PeerLocation> = {}): PeerLocation => ({
  crewId: 'c1', userId, username: userId, lat, lng: -81, capturedAt: ago(ageMs), serverAt: ago(ageMs), ...over,
});
const peers = (...list: PeerLocation[]) => Object.fromEntries(list.map((p) => [p.userId, p]));
const status = (user_id: string, ageMs: number, over: Partial<CrewMemberStatus> = {}): CrewMemberStatus => ({
  crew_id: 'c1', user_id, status: 'break', target_meeting_point_id: null, eta_minutes: null, note: null, updated_at: ago(ageMs), ...over,
});
const sos = (userId: string, ageMs: number, over: Partial<SosEntry> = {}): SosEntry => ({
  crewId: 'c1', userId, username: userId, raisedAt: ago(ageMs), position: { lat: 28.0005, lng: -81, accuracy: 9, capturedAt: ago(ageMs) }, ...over,
});

const BASE: CrewPeopleInput = {
  members: ['me', 'casey', 'sam', 'jordan'].map(member),
  statuses: [], peers: {}, lostContact: {}, sos: [], meetingPoints: [{ id: 'mp1', label: 'Ferris wheel' }],
  stages: [{ id: 'forest', name: 'Forest Stage', latitude: 28, longitude: -81 }, { id: 'unmapped', name: 'Mesa', latitude: null, longitude: null }],
  viewer: { coord: { latitude: 28.002, longitude: -81 }, at: NOW - MIN },
  selfUserId: 'me', blockedUserIds: [], offline: false, ended: false, nowMs: NOW,
};
const list = (over: Partial<CrewPeopleInput> = {}) => crewPeople({ ...BASE, ...over });
const ids = (over: Partial<CrewPeopleInput> = {}) => list(over).rows.map((r) => r.userId);
const row = (userId: string, over: Partial<CrewPeopleInput> = {}) => list({ all: true, ...over }).rows.find((r) => r.userId === userId);

describe('crewPeople: who and how many', () => {
  it('gives nobody for a crew that has not loaded, and you alone', () => {
    expect(list({ members: [] })).toEqual({ rows: [], more: 0 });
    expect(list({ members: [member('me')] })).toEqual({
      rows: [{ userId: 'me', name: 'You', line: 'Say where you are', stageId: null, walkMin: null, old: false, live: false, sos: null }],
      more: 0,
    });
  });
  it('shows everybody up to five, then five and the total', () => {
    for (const [size, rows, more] of [[4, 4, 0], [5, 5, 0], [6, 5, 6], [12, 5, 12], [30, 5, 30]] as const) {
      const out = list({ members: many(size) });
      expect([out.rows.length, out.more]).toEqual([rows, more]);
    }
  });
  it('gives every row after "Show all", in the same order', () => {
    const short = list({ members: many(30) }).rows;
    const all = list({ members: many(30), all: true });
    expect([all.rows.length, all.more]).toEqual([30, 30]);
    expect(all.rows.slice(0, 5)).toEqual(short);
  });
  it('keeps everyone who needs help in view on top of the five', () => {
    const calls = Array.from({ length: 7 }, (_, k) => sos(`u${20 + k}`, (k + 1) * MIN));
    const out = list({ members: many(30), sos: calls });
    expect(out.rows.filter((r) => r.sos).map((r) => r.userId)).toEqual(['u20', 'u21', 'u22', 'u23', 'u24', 'u25', 'u26']);
    expect(out.rows).toHaveLength(12);
    expect(out.rows[7]!.name).toBe('You');
    expect(out.more).toBe(30);
  });
});

describe('crewPeople: order', () => {
  it('goes SOS, you, live by walk, old by age, status by age, no signal by name', () => {
    expect(
      ids({
        members: ['zoe', 'ann', 'st2', 'st1', 'lost', 'stale', 'far', 'near', 'me', 'help'].map(member),
        peers: peers(peer('far', 28.02), peer('near', 28.003), peer('stale', 28, 50_000)),
        lostContact: { lost: ago(9 * MIN) },
        statuses: [status('st2', 20 * MIN), status('st1', 2 * MIN)],
        sos: [sos('help', MIN)],
        all: true,
      }),
    ).toEqual(['help', 'me', 'near', 'far', 'stale', 'lost', 'st1', 'st2', 'ann', 'zoe']);
  });
  it('sorts live people by name without your own position, so that they do not jump', () => {
    const live = peers(peer('sam', 28.003), peer('casey', 28.02));
    expect(ids({ peers: live, viewer: { coord: null, at: null } })).toEqual(['me', 'casey', 'sam', 'jordan']);
  });
  it('sorts live people with the same walk by name, not by who set a status last', () => {
    const live = peers(peer('sam', 28.003), peer('casey', 28.003));
    const statuses = [status('sam', MIN), status('casey', 9 * MIN)];
    expect(ids({ peers: live, statuses })).toEqual(['me', 'casey', 'sam', 'jordan']);
  });
  it('sorts by the newer of position and status', () => {
    // casey and jordan were seen first and set a status later; sam was seen after the status.
    const lostContact = { casey: ago(2 * MIN), jordan: ago(3 * MIN), sam: ago(30 * MIN) };
    const statuses = [status('casey', 1.5 * MIN), status('jordan', MIN), status('sam', 40 * MIN)];
    expect(ids({ lostContact, statuses })).toEqual(['me', 'sam', 'jordan', 'casey']);
  });
  it('puts the SOS of friends before yours, newest first', () => {
    expect(ids({ sos: [sos('me', 0), sos('casey', 5 * MIN), sos('sam', MIN)] })).toEqual(['sam', 'casey', 'me', 'jordan']);
  });
});

describe('crewPeople: the words of a row', () => {
  it('names the stage and the walk of a live person', () => {
    expect(row('casey', { peers: peers(peer('casey', 28.0005)) })).toEqual({
      userId: 'casey', name: 'casey', line: 'Forest Stage', stageId: 'forest', walkMin: 3, old: false, live: true, sos: null,
    });
    expect(row('casey', { peers: peers(peer('casey', 28.01)) })).toMatchObject({ line: 'Live now', stageId: null, live: true });
  });
  it('gives no walk while your own position is unknown, old or out of range', () => {
    const live = peers(peer('casey', 28.0005));
    for (const viewer of [{ coord: null, at: null }, { ...BASE.viewer, at: NOW - 5 * MIN - 1 }, { coord: { latitude: 40, longitude: -81 }, at: NOW }])
      expect(row('casey', { peers: live, viewer })).toMatchObject({ line: 'Forest Stage', walkMin: null, live: true });
  });
  it('never shows an old position as live', () => {
    // LIVE_LOCATION.FRESH_MS is 30 s, STALE_MS 120 s; the sweep of the store can be late.
    expect(row('casey', { peers: peers(peer('casey', 28, 30_000)) })!.live).toBe(true);
    for (const ageMs of [30_001, 120_001]) expect(row('casey', { peers: peers(peer('casey', 28, ageMs)) })).toMatchObject({ live: false, old: true, walkMin: null });
    expect(row('casey', { peers: peers(peer('casey', 28, 22 * MIN)) })!.line).toBe('Seen 22 min ago, by Forest Stage');
    expect(row('casey', { peers: peers(peer('casey', 28.01, 22 * MIN)) })!.line).toBe('Seen 22 min ago');
    expect(row('casey', { lostContact: { casey: ago(125 * MIN) } })).toMatchObject({ line: 'Seen 2 h ago', old: true, stageId: null });
  });
  it('ignores a position of unknown age and a share that is over', () => {
    for (const over of [{ serverAt: 'soon' }, { expiresAt: ago(0) }])
      expect(row('casey', { peers: peers(peer('casey', 28, 5_000, over)) })).toMatchObject({ line: 'No signal yet', stageId: null, live: false, old: true });
  });
  it('reads a status with its age, note and target, and drops one after four hours', () => {
    const line = (st: CrewMemberStatus) => row('casey', { statuses: [st] })!.line;
    expect(row('casey', { statuses: [status('casey', 9 * MIN)] })).toMatchObject({ line: 'Taking a break, 9 min ago', old: false, live: false, walkMin: null });
    expect(line(status('casey', 9 * MIN, { status: 'at-stage', note: 'Main · Stage' }))).toBe('At Main · Stage, 9 min ago');
    expect(line(status('casey', 0, { status: 'on-my-way', target_meeting_point_id: 'mp1', note: 'with Al' }))).toBe('On my way, Ferris wheel, with Al, 1 min ago');
    expect(row('casey', { statuses: [status('casey', 4 * 60 * MIN)] })).toMatchObject({ line: 'No signal yet', old: true });
  });
  it('lets a status that is newer than the last position win', () => {
    const lostContact = { casey: ago(120 * MIN) };
    const said = (over: Partial<CrewMemberStatus>) => ({ lostContact, statuses: [status('casey', MIN, over)] });
    expect(row('casey', said({ status: 'at-stage', note: 'Main Stage' }))).toMatchObject({ line: 'At Main Stage, 1 min ago', old: false, live: false, walkMin: null });
    expect(row('casey', said({ status: 'lost' }))).toMatchObject({ line: 'Lost — come find me, 1 min ago', old: false });
    // A fix of 30 to 120 s: still shared, no longer live. The stage of that fix goes too.
    expect(row('casey', { peers: peers(peer('casey', 28, 90_000)), statuses: [status('casey', 60_000)] })).toMatchObject({
      line: 'Taking a break, 1 min ago', old: false, live: false, stageId: null,
    });
  });
  it('keeps the last position while it is as new as the status, or the person is live', () => {
    const statuses = [status('casey', 9 * MIN)];
    for (const ageMs of [2 * MIN, 9 * MIN]) {
      const line = `Seen ${ageMs / MIN} min ago`;
      expect(row('casey', { lostContact: { casey: ago(ageMs) }, statuses })).toMatchObject({ line, old: true });
      expect(row('casey', { peers: peers(peer('casey', 28, ageMs)), statuses })).toMatchObject({ line: `${line}, by Forest Stage`, old: true, stageId: 'forest' });
    }
    // Live wins over any status, also over one set after the last fix.
    expect(row('casey', { peers: peers(peer('casey', 28, 20_000)), statuses: [status('casey', 0)] })).toMatchObject({ line: 'Forest Stage', stageId: 'forest', live: true, old: false });
  });
  it('shows your own status, never your own position', () => {
    expect(row('me', { statuses: [status('me', 2 * MIN)], peers: peers(peer('me', 28)) })).toMatchObject({ name: 'You', line: 'Taking a break, 2 min ago', stageId: null, live: false, walkMin: null });
  });
});

describe('crewPeople: "Lost, come find me" is a call for help', () => {
  const LOST = 'Lost — come find me';
  const lost = (userId: string, ageMs: number, over: Partial<CrewMemberStatus> = {}) => status(userId, ageMs, { status: 'lost', ...over });
  it('stands after every SOS, newest first, before you and the live people', () => {
    const over = {
      members: ['near', 'me', 'ann', 'zoe', 'help'].map(member),
      peers: peers(peer('near', 28.002), peer('ann', 28.0005)),
      statuses: [lost('ann', 9 * MIN), lost('zoe', 2 * MIN)],
    };
    expect(ids({ ...over, sos: [sos('help', MIN)] })).toEqual(['help', 'zoe', 'ann', 'me', 'near']);
    expect(ids({ ...over, sos: [sos('help', MIN), sos('me', 0)] })).toEqual(['help', 'me', 'zoe', 'ann', 'near']);
  });
  it('stays in view on top of the five', () => {
    const live = Array.from({ length: 8 }, (_, k) => peer(`u0${k + 1}`, 28.002));
    const out = list({ members: many(30), peers: peers(...live), statuses: ['u20', 'u21', 'u22', 'u23', 'u24', 'u25'].map((id, k) => lost(id, k * MIN)) });
    expect(out.rows.map((r) => r.userId)).toEqual(['u20', 'u21', 'u22', 'u23', 'u24', 'u25', 'me', 'u01', 'u02', 'u03', 'u04']);
    expect(out.more).toBe(30);
  });
  it('shows the words of a live person with the stage and the walk', () => {
    const at = (lat: number) => row('casey', { peers: peers(peer('casey', lat)), statuses: [lost('casey', 9 * MIN, { note: 'by the gate' })] });
    expect(at(28.0005)).toMatchObject({ line: `${LOST}, by the gate, 9 min ago, Forest Stage`, stageId: 'forest', walkMin: 3, live: true, old: false });
    expect(at(28.01)).toMatchObject({ line: `${LOST}, by the gate, 9 min ago`, stageId: null, live: true });
  });
  it('gives the last stage with its age when the person is no longer live', () => {
    // The position may be newer or older than the status: a place to start the search is better than none.
    for (const ageMs of [9 * MIN, MIN]) {
      const over = { peers: peers(peer('casey', 28, 2 * MIN)), statuses: [lost('casey', ageMs)] };
      const words = `${LOST}, ${ageMs / MIN} min ago`;
      expect(row('casey', over)).toMatchObject({ line: `${words}. Seen 2 min ago, by Forest Stage`, stageId: 'forest', walkMin: null, live: false, old: true });
      expect(row('casey', { ...over, offline: true })).toMatchObject({ line: `${words}. Forest Stage, 2 min ago`, old: true });
    }
    // Seen after the status, but nobody knows where.
    expect(row('casey', { lostContact: { casey: ago(MIN) }, statuses: [lost('casey', 9 * MIN)] })).toMatchObject({ line: `${LOST}, 9 min ago`, old: false });
  });
  it('does nothing once the status is four hours old', () => {
    const over = { peers: peers(peer('casey', 28)), statuses: [lost('sam', 4 * 60 * MIN), lost('casey', 4 * 60 * MIN)] };
    expect(list(over).rows.map((r) => [r.userId, r.line])).toEqual([
      ['me', 'Say where you are'], ['casey', 'Forest Stage'], ['jordan', 'No signal yet'], ['sam', 'No signal yet'],
    ]);
    expect(ids({ ...over, statuses: [lost('sam', 4 * 60 * MIN - 1)] })[0]).toBe('sam');
  });
  it('keeps your own row in its place', () => {
    expect(ids({ statuses: [lost('me', 0), lost('sam', 9 * MIN)] })).toEqual(['sam', 'me', 'casey', 'jordan']);
  });
  it('gives no row to a blocked person, and an SOS goes before the status', () => {
    const statuses = [lost('casey', MIN)];
    expect(ids({ statuses, blockedUserIds: ['casey'] })).toEqual(['me', 'jordan', 'sam']);
    expect(row('casey', { statuses, sos: [sos('casey', MIN)] })!.line).toBe('1 min ago, 3 min walk');
  });
  it('keeps the list after the festival, but not for a blocked person or for you', () => {
    const over = { ended: true, statuses: [lost('casey', MIN)] };
    expect(ids(over)).toEqual(['casey', 'me', 'jordan', 'sam']);
    expect(ids({ ...over, blockedUserIds: ['casey'] })).toEqual([]);
    expect(ids({ ...over, statuses: [lost('me', MIN)] })).toEqual([]);
  });
});

describe('crewPeople: no signal on this device', () => {
  const offline = { offline: true, statuses: [status('sam', 9 * MIN), status('me', MIN)], sos: [sos('jordan', 2 * MIN)] };
  it('makes everybody but you old and gives no walk', () => {
    const out = list({ ...offline, peers: peers(peer('casey', 28)) });
    expect(out.rows.map((r) => [r.userId, r.old, r.live, r.walkMin])).toEqual([
      ['jordan', true, false, null], ['me', false, false, null], ['casey', true, false, null], ['sam', true, false, null],
    ]);
    expect(out.rows.map((r) => r.line)).toEqual(['2 min ago', 'Taking a break, 1 min ago', 'Forest Stage, 1 min ago', 'Taking a break, 9 min ago']);
  });
  it('gives the newer of position and status here too', () => {
    const at = (ageMs: number) => row('casey', { offline: true, peers: peers(peer('casey', 28, 5_000)), statuses: [status('casey', ageMs)] });
    expect(at(0)).toMatchObject({ line: 'Taking a break, 1 min ago', stageId: null, old: true, live: false });
    expect(at(MIN)).toMatchObject({ line: 'Forest Stage, 1 min ago', stageId: 'forest', old: true });
  });
  it('says when they were seen away from every stage', () => {
    expect(row('casey', { offline: true, peers: peers(peer('casey', 28.01, 5 * MIN)) })!.line).toBe('Seen 5 min ago');
  });
});

describe('crewPeople: SOS', () => {
  it('gives the age, the walk and the stage it was sent from', () => {
    // Someone who also shares live: the row stays about the call.
    const out = row('casey', { sos: [sos('casey', MIN)], peers: peers(peer('casey', 28.02)) });
    expect(out).toMatchObject({ line: '1 min ago, 3 min walk', walkMin: 3, stageId: 'forest', old: false, live: false, sos: { userId: 'casey' } });
  });
  it('names the stage of a call from someone who does not share live', () => {
    expect(row('casey', { sos: [sos('casey', MIN)] })).toMatchObject({ stageId: 'forest' });
  });
  it('says so when no position came', () => {
    const none = { position: undefined };
    expect(row('casey', { sos: [sos('casey', MIN, none)], peers: peers(peer('casey', 28)) })).toMatchObject({
      line: '1 min ago. No location yet. Call or message them.', walkMin: null, stageId: null,
    });
  });
  it('gives the age of a position from before the call, and says about', () => {
    const position = { lat: 28.0005, lng: -81, accuracy: 9, capturedAt: ago(14 * MIN) };
    expect(row('casey', { sos: [sos('casey', MIN, { position })] })).toMatchObject({ line: 'Location from 14 min ago, about 3 min walk', old: true });
  });
  it('says about for a rough position', () => {
    for (const accuracy of [400, undefined]) {
      const position = { lat: 28.0005, lng: -81, accuracy, capturedAt: ago(MIN) };
      expect(row('casey', { sos: [sos('casey', MIN, { position })] })).toMatchObject({ line: '1 min ago, about 3 min walk', old: false });
    }
  });
  it('leaves the walk out without your own position', () => {
    expect(row('casey', { sos: [sos('casey', MIN)], viewer: { coord: null, at: null } })!.line).toBe('1 min ago');
  });
  it('tells you who saw yours', () => {
    const seenBy = ['jordan', 'casey'].map((id) => ({ userId: id, username: id })) as SosEntry['seenBy'];
    expect(row('me', { sos: [sos('me', 2 * MIN, { seenBy })] })).toMatchObject({ name: 'You', line: 'Seen by jordan and casey. 2 min ago', walkMin: null, old: false });
  });
  it('gives a row to someone who is not in the member list yet', () => {
    expect(ids({ members: [], sos: [sos('newbie', MIN)] })).toEqual(['newbie']);
  });
});

describe('crewPeople: blocked people', () => {
  const blockedUserIds = ['casey'];
  const known = { peers: peers(peer('casey', 28)), lostContact: { casey: ago(MIN) }, statuses: [status('casey', MIN, { note: 'secret' })] };
  it('has no row for them and does not count them', () => {
    const out = list({ members: many(6).concat(member('casey')), ...known, blockedUserIds });
    expect(out.rows.some((r) => r.userId === 'casey')).toBe(false);
    expect(out.more).toBe(6);
  });
  it('still shows their SOS, and only that', () => {
    const out = row('casey', { ...known, blockedUserIds, sos: [sos('casey', MIN, { position: undefined })] });
    expect(out).toMatchObject({ line: '1 min ago. No location yet. Call or message them.', stageId: null, walkMin: null, live: false });
  });
});

describe('crewPeople: after the festival', () => {
  it('is empty until someone shares or needs help', () => {
    const ended = { ended: true, statuses: [status('casey', MIN)] };
    expect(list(ended)).toEqual({ rows: [], more: 0 });
    expect(list({ ...ended, peers: peers(peer('sam', 28)) }).rows.map((r) => [r.userId, r.line])).toEqual([
      ['me', null], ['sam', 'Forest Stage'], ['casey', 'Taking a break, 1 min ago'], ['jordan', 'No signal yet'],
    ]);
    expect(ids({ ...ended, sos: [sos('casey', MIN)] })[0]).toBe('casey');
    // An old fix still counts as sharing when a newer status took its place in the row.
    expect(ids({ ...ended, peers: peers(peer('casey', 28, 90_000)) })).toEqual(['me', 'casey', 'jordan', 'sam']);
    // A share that you cannot see must not open the list.
    expect(list({ ...ended, peers: peers(peer('sam', 28)), blockedUserIds: ['sam'] }).rows).toEqual([]);
  });
});
