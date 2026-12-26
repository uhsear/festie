import { describe, expect, it } from 'vitest';
import { makeFestivalSet } from '../test-fixtures/festivalSet';
import type { CrewMeetingPoint, PeerLocation, SosEntry } from '../types/domain';
import { arrowTrust, positionErrorM } from './guide';
import { guideTargets, nearestOfType, type GuideTargetsInput } from './guideTargets';
import { hereWords } from './guideWords';
import type { MapPin } from './mapPins';
import type { MapZone } from './mapZones';

const TZ = 'America/New_York';
/** 9:00 PM in New York on the first festival day. */
const NOW = Date.parse('2027-04-11T01:00:00Z');
const ago = (ms: number) => new Date(NOW - ms).toISOString();

const pin = (kind: MapPin['kind'], id: string, over: Partial<MapPin> = {}): MapPin => ({ id, kind, label: id, latitude: 28.5, longitude: -81.4, ...over });
const stage = (id: string, latitude: number, label = id) => pin('stage', id, { latitude, label });
const amenity = (id: string, amenityType: MapPin['amenityType'], latitude: number, label = '') => pin('amenity', id, { amenityType, latitude, label });
const zone = (id: string, over: Partial<MapZone> = {}): MapZone => ({
  id, label: id, color: '#3ad29f', rings: [[[-81.4, 28.5], [-81.39, 28.5], [-81.39, 28.51]]], centroid: { latitude: 28.503, longitude: -81.393 }, ...over,
});
const meet = (id: string, over: Partial<CrewMeetingPoint> = {}): CrewMeetingPoint => ({
  id, crew_id: 'c1', created_by: 'u1', label: id, location: '', type: 'during', meet_at: null, stage_reference: null,
  latitude: 28.5, longitude: -81.4, active: true, created_at: ago(1e6), ...over,
});
const peer = (userId: string, username: string, over: Partial<PeerLocation> = {}): PeerLocation => ({
  crewId: 'c1', userId, username, lat: 28.6, lng: -81.3, capturedAt: ago(5000), serverAt: ago(5000), ...over,
});
const sos = (userId: string, username: string, over: Partial<SosEntry> = {}): SosEntry => ({
  crewId: 'c1', userId, username, position: { lat: 28.4, lng: -81.2, accuracy: 9, capturedAt: ago(60_000) }, raisedAt: ago(60_000), ...over,
});

const EMPTY: GuideTargetsInput = {
  stagePins: [], amenityPins: [], zones: [], meetingPoints: [], peers: {}, sos: [], members: [], selfUserId: 'me', blockedUserIds: [],
  sets: [], days: [{ date: '2027-04-10' }, { date: '2027-04-11' }], timeZone: TZ, nowMs: NOW,
};
const list = (over: Partial<GuideTargetsInput>) => guideTargets({ ...EMPTY, ...over });
const keys = (over: Partial<GuideTargetsInput>) => list(over).map((t) => t.key);

describe('guideTargets', () => {
  it('gives SOS first, then the crew, places, stages and areas', () => {
    const all = list({
      stagePins: [stage('mesa', 28.51)],
      amenityPins: [amenity('w1', 'water', 28.52), amenity('in', 'entrance', 28.53)],
      zones: [zone('camp')],
      meetingPoints: [meet('cactus')],
      peers: { u2: peer('u2', 'maya') },
      sos: [sos('u3', 'theo')],
    });
    expect(all.map((t) => [t.key, t.kind])).toEqual([
      ['sos:u3', 'sos'], ['mp:cactus', 'meeting-point'], ['peer:u2', 'peer'], ['amenity:w1', 'amenity'], ['amenity:in', 'gate'], ['stage:mesa', 'stage'], ['zone:camp', 'zone'],
    ]);
    expect(all[0]).toEqual({ key: 'sos:u3', kind: 'sos', name: 'theo', coord: { latitude: 28.4, longitude: -81.2 }, ageMs: 60_000, accuracyM: 9 });
    expect(all.at(-1)!.rings).toEqual(zone('camp').rings);
  });
  it('gives nothing for an empty festival', () => {
    expect(list({})).toEqual([]);
    expect(list({ days: [], timeZone: undefined, stagePins: [stage('mesa', 28.5)] })).toEqual([{ key: 'stage:mesa', kind: 'stage', name: 'mesa', coord: { latitude: 28.5, longitude: -81.4 } }]);
  });

  describe('friends', () => {
    it('leaves out who stopped, whose share is over, who is blocked, and yourself', () => {
      expect(keys({ peers: {} })).toEqual([]);
      expect(keys({ peers: { a: peer('a', 'A', { serverAt: ago(121_000) }) } })).toEqual([]);
      expect(keys({ peers: { a: peer('a', 'A', { expiresAt: ago(0) }), b: peer('b', 'B', { expiresAt: ago(-1000) }) } })).toEqual(['peer:b']);
      expect(keys({ peers: { a: peer('a', 'A'), b: peer('b', 'B') }, blockedUserIds: ['a'] })).toEqual(['peer:b']);
      expect(keys({ peers: { me: peer('me', 'Me') } })).toEqual([]);
    });
    it('leaves out a friend without a position or without a time for it', () => {
      expect(keys({ peers: { a: peer('a', 'A', { lat: NaN }), b: peer('b', 'B', { serverAt: 'soon' }) } })).toEqual([]);
    });
    it('keeps an old position with its age, and follows a friend who moves', () => {
      expect(list({ peers: { a: peer('a', 'A', { serverAt: ago(74_000), accuracy: 12 }) } })[0]).toMatchObject({ ageMs: 74_000, accuracyM: 12 });
      expect(list({ peers: { a: peer('a', 'A', { lat: 28.7 }) } })[0]!.coord.latitude).toBe(28.7);
      // A server clock ahead of the phone is not a negative age.
      expect(list({ peers: { a: peer('a', 'A', { serverAt: ago(-3000), capturedAt: ago(-3000) }) } })[0]!.ageMs).toBe(0);
    });
    it('counts the age from the fix, not from when the server got it', () => {
      const one = (over: Partial<PeerLocation>) => list({ peers: { a: peer('a', 'A', over) } })[0];
      expect(one({ serverAt: ago(2000), capturedAt: ago(62_000) })).toMatchObject({ ageMs: 62_000, driftMs: 62_000 });
      expect(one({ serverAt: ago(70_000), capturedAt: ago(5000) })?.ageMs).toBe(70_000);
      expect(one({ serverAt: ago(2000), capturedAt: 'soon' })?.ageMs).toBe(2000);
      // The app drops a friend by the time of the server alone.
      expect(one({ serverAt: ago(119_000), capturedAt: ago(170_000) })?.ageMs).toBe(170_000);
    });
    it('says that the accuracy is unknown when the phone sent none, and only for a person', () => {
      const all = list({ peers: { a: peer('a', 'A') }, sos: [sos('b', 'B', { position: { lat: 28.4, lng: -81.2, capturedAt: ago(60_000) } })], stagePins: [stage('mesa', 28.5)] });
      expect(all.map((t) => t.accuracyM)).toEqual([null, null, undefined]);
    });
    it('uses the name the crew sees, sorted by it', () => {
      const peers = { a: peer('a', 'zz_9'), b: peer('b', 'bo'), c: peer('c', ' ') };
      expect(list({ peers, members: [{ userId: 'a', name: 'Ana', username: 'zz_9' }] }).map((t) => t.name)).toEqual(['Ana', 'bo', 'Crew member']);
    });
  });

  describe('SOS', () => {
    it('puts the newest first, and shows one from a person you blocked', () => {
      const calls = [sos('u3', 'theo', { raisedAt: ago(600_000) }), sos('u4', 'jo', { raisedAt: ago(5000) })];
      expect(keys({ sos: calls, blockedUserIds: ['u3', 'u4'] })).toEqual(['sos:u4', 'sos:u3']);
    });
    it('is no target without a position, when it is yours, or after it is cleared', () => {
      expect(keys({ sos: [sos('u3', 'theo', { position: undefined }), sos('me', 'me')] })).toEqual([]);
      expect(keys({ sos: [] })).toEqual([]);
    });
    it('tells when its position is from long before the call', () => {
      const from = (capturedMsAgo: number) => {
        const position = { lat: 28.4, lng: -81.2, accuracy: 9, capturedAt: ago(capturedMsAgo) };
        return list({ sos: [sos('u3', 'theo', { position })] })[0]!;
      };
      const old = from(3_600_000);
      expect(old).toMatchObject({ ageMs: 60_000, driftMs: 3_540_000, accuracyM: 9 });
      expect(hereWords({ ...old, targetAgeMs: old.ageMs, targetDriftMs: old.driftMs }).body).toBe('Last known spot of theo, 1 h old.');
      expect(arrowTrust('sure', 8, 1000, positionErrorM(8, 0, old.accuracyM, old.driftMs), 0, old.driftMs).trust).toBe('rough');
      // Every second before the call counts for the arrow. A fix from the call itself or after it has no drift.
      expect([60_001, 64_000, 90_000, 91_000, 60_000, 5000].map((ms) => from(ms).driftMs)).toEqual([1, 4000, 30_000, 31_000, undefined, undefined]);
      // The words call it old only after 30 s.
      const said = (ms: number) => { const p = from(ms); return hereWords({ ...p, targetAgeMs: p.ageMs, targetDriftMs: p.driftMs }).body; };
      expect([64_000, 90_000, 91_000].map(said)).toEqual([
        'theo sent the SOS from here 1 min ago.', 'theo sent the SOS from here 1 min ago.', 'Last known spot of theo, 1 min old.',
      ]);
    });
    it('leads to where a caller who shares is now, with the age of that position', () => {
      const peers = { u3: peer('u3', 'theo', { accuracy: 12 }) };
      const live = { coord: { latitude: 28.6, longitude: -81.3 }, ageMs: 5000, driftMs: 5000, accuracyM: 12, live: true };
      for (const position of [undefined, { lat: 28.4, lng: -81.2, capturedAt: ago(5000) }]) {
        expect(list({ sos: [sos('u3', 'theo', { position })], peers })[0]).toMatchObject({ key: 'sos:u3', kind: 'sos', ...live });
      }
      // An hour-old call from someone who shares is still the older one.
      const calls = [sos('u3', 'theo', { raisedAt: ago(3_600_000) }), sos('u4', 'jo')];
      expect(keys({ sos: calls, peers })).toEqual(['sos:u4', 'sos:u3', 'peer:u3']);
    });
    it('keeps the position of the call when it is newer, or when the share is over, broken or from someone you blocked', () => {
      const theo = (over: Partial<PeerLocation>) => ({ u3: peer('u3', 'theo', over) });
      const cases: Partial<GuideTargetsInput>[] = [
        { peers: theo({ capturedAt: ago(60_001) }) }, { peers: theo({ expiresAt: ago(0) }) }, { peers: theo({ lat: NaN }) },
        { peers: theo({}), blockedUserIds: ['u3'] },
      ];
      for (const over of cases) {
        const call = list({ sos: [sos('u3', 'theo')], ...over })[0]!;
        expect(call).toMatchObject({ coord: { latitude: 28.4, longitude: -81.2 }, ageMs: 60_000, accuracyM: 9 });
        expect(call.live).toBeUndefined();
      }
    });
    it('stays a target when nobody can say how old it is', () => {
      expect(list({ sos: [sos('u3', 'theo', { raisedAt: '' })] })[0]).toMatchObject({ key: 'sos:u3', ageMs: undefined });
    });
  });

  describe('meeting spots', () => {
    it('gives the next one by time, then the ones without a time', () => {
      const at = (min: number) => new Date(NOW + min * 60_000).toISOString();
      const meetingPoints = [meet('none'), meet('late', { meet_at: at(90) }), meet('over', { meet_at: at(-31) }), meet('soon', { meet_at: at(10) }), meet('now', { meet_at: at(-10) })];
      expect(keys({ meetingPoints })).toEqual(['mp:now', 'mp:soon', 'mp:late', 'mp:none', 'mp:over']);
    });
    it('moves a daily meeting to its next day', () => {
      // 10 PM each day, first set two days ago: it is today at 10 PM, before the one at 11 PM.
      const daily = meet('daily', { meet_at: '2027-04-09T02:00:00Z', recurs_daily: true });
      expect(keys({ meetingPoints: [meet('eleven', { meet_at: '2027-04-11T03:00:00Z' }), daily] })).toEqual(['mp:daily', 'mp:eleven']);
    });
    it('leaves out a removed or expired one, and one without a position', () => {
      expect(keys({ meetingPoints: [meet('off', { active: false }), meet('old', { expires_at: ago(1) }), meet('text', { latitude: null, longitude: null }), meet('ok', { expires_at: ago(-1000) })] })).toEqual(['mp:ok']);
    });
  });

  describe('stages', () => {
    it('leaves out a stage without a position, and stages that share a placeholder', () => {
      expect(keys({ stagePins: [stage('a', 28.5), stage('b', 28.5), stage('c', 28.51), stage('d', NaN)] })).toEqual(['stage:c']);
    });
    const sets = [
      makeFestivalSet({ id: 's1', stageId: 'mesa', dayIndex: 0, startTime: '20:30', endTime: '21:15', artist: 'Kestrel' }),
      makeFestivalSet({ id: 's2', stageId: 'mesa', dayIndex: 0, startTime: '21:15', endTime: '22:30', artist: 'Lark', artists: [], displayName: 'Lark & Friends' }),
      makeFestivalSet({ id: 's3', stageId: 'mesa', dayIndex: 0, startTime: '00:30', endTime: '01:30', artist: 'Owl' }),
      makeFestivalSet({ id: 's4', stageId: 'mesa', dayIndex: 1, startTime: '20:00', endTime: '21:00', artist: 'Heron' }),
      makeFestivalSet({ id: 's5', stageId: 'other', dayIndex: 0, startTime: '21:00', endTime: '23:00', artist: 'Not here' }),
    ];
    const setAt = (iso: string) => guideTargets({ ...EMPTY, stagePins: [stage('mesa', 28.5)], sets, nowMs: Date.parse(iso) })[0]!.set;
    it('names the set of now, then the next one, also after midnight', () => {
      expect(setAt('2027-04-11T01:00:00Z')).toEqual({ artist: 'Kestrel', startMs: Date.parse('2027-04-11T00:30:00Z'), endMs: Date.parse('2027-04-11T01:15:00Z') });
      expect(setAt('2027-04-11T01:15:00Z')?.artist).toBe('Lark & Friends');
      expect(setAt('2027-04-11T03:00:00Z')).toEqual({ artist: 'Owl', startMs: Date.parse('2027-04-11T04:30:00Z'), endMs: Date.parse('2027-04-11T05:30:00Z') });
      expect(setAt('2027-04-11T05:00:00Z')?.artist).toBe('Owl');
    });
    it('names no set of tomorrow, before the festival or after it', () => {
      expect(setAt('2027-04-11T06:00:00Z')).toBeUndefined();
      expect(setAt('2027-04-01T01:00:00Z')).toBeUndefined();
      expect(setAt('2027-04-20T01:00:00Z')).toBeUndefined();
    });
    it('names no set that has no name', () => {
      const nameless = [makeFestivalSet({ stageId: 'mesa', dayIndex: 0, startTime: '21:30', endTime: '22:30' })];
      expect(list({ stagePins: [stage('mesa', 28.5)], sets: nameless })[0]!.set).toBeUndefined();
    });
  });

  describe('places and areas', () => {
    it('names a place without a label by its type, and keeps two with the same name apart', () => {
      const all = list({ amenityPins: [amenity('a', 'atm', 28.5), amenity('b', 'food', 28.51, 'Tacos'), amenity('c', 'food', 28.52, 'Tacos')] });
      expect(all.map((t) => [t.key, t.name])).toEqual([['amenity:a', 'ATM'], ['amenity:b', 'Tacos'], ['amenity:c', 'Tacos']]);
    });
    it('gives the nearest place of a type, and none without a position or a match', () => {
      const all = list({ amenityPins: [amenity('far', 'water', 28.6), amenity('near', 'water', 28.51), amenity('food', 'food', 28.5)] });
      const self = { latitude: 28.5, longitude: -81.4 };
      expect(nearestOfType(all, 'water', self)?.key).toBe('amenity:near');
      expect(nearestOfType(all, 'water', null)).toBeNull();
      expect(nearestOfType(all, 'atm', self)).toBeNull();
    });
    it('gives an entrance and an exit the wider circle of a gate', () => {
      const all = list({ amenityPins: [amenity('in', 'entrance', 28.5), amenity('out', 'exit', 28.51), amenity('w', 'water', 28.52)] });
      expect(all.map((t) => t.kind)).toEqual(['gate', 'gate', 'amenity']);
    });
    it('never leads into an area that the caller calls no-go', () => {
      const zones = [zone('camp'), zone('pit', { label: 'No-go' })];
      expect(keys({ zones, isNoGo: (z) => z.label === 'No-go' })).toEqual(['zone:camp']);
      expect(keys({ zones })).toEqual(['zone:camp', 'zone:pit']);
    });
    it('marks a person and a meeting spot anywhere inside a no-go area, and nothing else', () => {
      const pit = zone('pit', { rings: [[[-81.5, 28], [-81.3, 28], [-81.3, 29], [-81.5, 29]], [[-81.42, 28.7], [-81.38, 28.7], [-81.38, 28.8], [-81.42, 28.8]]] });
      const all = {
        meetingPoints: [meet('in'), meet('hole', { latitude: 28.75 }), meet('out', { longitude: -81 })],
        peers: { u2: peer('u2', 'maya', { lng: -81.4 }) }, sos: [sos('u3', 'theo', { position: { lat: 28.4, lng: -81.4, capturedAt: ago(0) } })],
        amenityPins: [amenity('w1', 'water', 28.52)], stagePins: [stage('mesa', 28.51)], zones: [pit],
      };
      const marked = (isNoGo?: GuideTargetsInput['isNoGo']) => list({ ...all, isNoGo }).filter((t) => t.noGo).map((t) => t.key);
      expect(marked(() => true)).toEqual(['sos:u3', 'mp:in', 'peer:u2']);
      expect(marked(() => false)).toEqual([]);
      expect(marked()).toEqual([]);
    });
    it('names an area without a label, and leaves out one without a shape', () => {
      expect(list({ zones: [zone('z', { label: ' ' }), zone('flat', { centroid: null })] }).map((t) => [t.key, t.name])).toEqual([['zone:z', 'Area']]);
    });
  });

  it('keeps a long, Arabic, Chinese or emoji name whole', () => {
    const names = ['المسرح الكبير', '沙漠舞台', '🌵🔥', 'x'.repeat(300)];
    expect(list({ stagePins: names.map((name, i) => stage(`s${i}`, 28.5 + i, name)) }).map((t) => t.name)).toEqual(names);
  });
});
