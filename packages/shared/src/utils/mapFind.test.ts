// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { describe, expect, it } from 'vitest';
import { dockLine, dockTiles, homeBounds, walkValue, type Bounds, type LineInput, type TileInput } from './mapFind';

const some: TileInput = {
  counts: { water: 7, toilet: 7, medical: 3, exit: 2, food: 9 },
  nearest: { water: '2 min' },
  crew: { live: 4, sharing: false },
  over: false,
  room: 5,
  stages: 8,
};
const words = (i: Partial<TileInput>) => dockTiles({ ...some, ...i }).map((t) => `${t.label} ${t.value}`);

describe('dockTiles', () => {
  it('crew first, then places, with a count while there is no walk time', () => {
    expect(words({})).toEqual(['Crew 4 live', 'Water 2 min', 'Restrooms 7 spots', 'First aid 3 spots', 'Way out 2 spots']);
    expect(words({ counts: { ...some.counts, water: 1 }, nearest: {} })[1]).toBe('Water 1 spot');
  });

  it('first aid never goes missing', () => {
    expect(dockTiles({ ...some, counts: { food: 2 } })).toContainEqual({ key: 'medical', label: 'First aid', value: 'Ask staff', missing: true });
  });

  it('only mapped kinds show, in the order of need', () => {
    expect(dockTiles({ ...some, counts: { atm: 1, info: 1, charging: 1 } }).map((t) => t.key)).toEqual(['crew', 'medical', 'charging', 'info', 'atm']);
  });

  it('4 tiles in the compact dock, 6 with the list for large text', () => {
    expect(dockTiles({ ...some, room: 4 }).map((t) => t.key)).toEqual(['crew', 'water', 'toilet', 'medical']);
    expect(words({ room: 6 })).toHaveLength(6);
    expect(words({ room: 6 }).at(-1)).toBe('List All');
  });

  it('nothing mapped: crew and the stages', () => {
    expect(words({ counts: {}, stages: 3 })).toEqual(['Crew 4 live', 'Stages 3 named']);
    expect(words({ counts: {}, stages: 0 })).toEqual(['Crew 4 live', 'Stages Not out yet']);
  });

  it.each([
    [{ live: 0, sharing: false }, 'None live'],
    [{ live: 1, sharing: false }, '1 live'],
    [{ live: 4, sharing: true }, 'Sharing'],
    ['none', 'Add'],
    ['guest', 'Sign in'],
  ] as const)('crew %j says %s', (crew, value) => {
    expect(dockTiles({ ...some, crew })[0]!.value).toBe(value);
  });

  it('after the festival the tiles stay only while somebody is live', () => {
    expect(words({ over: true, crew: { live: 0, sharing: false } })).toEqual([]);
    expect(words({ over: true, crew: 'guest' })).toEqual([]);
    expect(words({ over: true, crew: { live: 2, sharing: false }, stages: 1 })).toEqual(['Crew 2 live', 'Stages 1 stage']);
  });
});

describe('walkValue', () => {
  it('is honest about the fix', () => {
    expect(walkValue(3, 12, true)).toBe('3 min');
    expect(walkValue(3, 50, true)).toBe('3 min');
    expect(walkValue(3, 51, true)).toBe('~3 min');
    expect(walkValue(3, null, true)).toBe('3 min');
    expect(walkValue(3, 12, false)).toBeNull();
    expect(walkValue(null, 12, true)).toBeNull();
  });
});

describe('dockLine', () => {
  const next = { artist: 'Neon Pulse', stage: 'Forest', inMin: 22, clock: '10:15 PM', walkMin: 3, walk: '3 min' };
  const meeting = { label: 'Totem', inMin: 12, walk: '2 min' };
  const sos = { title: 'Maya Cruz needs help', near: 'by Forest', walk: '2 min', placed: true };

  it('says the first true thing', () => {
    const all: LineInput = {
      sos, placing: true, location: 'denied', meeting, far: '60 mi', next, overName: 'Demo Fest', save: { mb: 12 }, noSpots: true, stages: 0,
    };
    const order: (keyof LineInput)[] = ['sos', 'placing', 'location', 'meeting', 'far', 'next', 'overName', 'save', 'noSpots'];
    const kinds: string[] = [];
    const left = { ...all };
    for (const key of order) {
      kinds.push(dockLine(left).kind);
      delete left[key];
    }
    expect([...kinds, dockLine(left).kind]).toEqual(['sos', 'placing', 'location', 'meeting', 'far', 'next', 'over', 'save', 'no-spots', 'now']);
  });

  it('SOS: who, where and how far', () => {
    expect(dockLine({ stages: 5, sos })).toMatchObject({ lead: 'SOS from your crew', title: 'Maya Cruz needs help', sub: 'by Forest, 2 min walk', urgent: true });
    expect(dockLine({ stages: 5, sos: { ...sos, near: '', walk: null } }).sub).toBe('Tap to see where');
    // Without a position the line must not promise a place on the map.
    expect(dockLine({ stages: 5, sos: { ...sos, near: '', walk: null, placed: false } }).sub).toBe('Location not sent yet');
  });

  it('location: refused, and no fix', () => {
    expect(dockLine({ stages: 5, location: 'denied' })).toMatchObject({ cap: 'Location permission needed', title: 'Open Settings' });
    expect(dockLine({ stages: 5, location: 'unavailable' })).toMatchObject({ cap: 'No GPS here', title: 'Try again', sub: 'Move into the open first' });
  });

  it('a meeting leads from one hour before, and counts on after its time', () => {
    const lead = (inMin: number) => dockLine({ stages: 5, next, meeting: { ...meeting, inMin } });
    expect(lead(61).kind).toBe('next');
    expect(lead(60)).toMatchObject({ lead: 'Meet in 1 h', title: 'Totem', sub: '2 min walk', urgent: false });
    expect(lead(15)).toMatchObject({ lead: 'Meet in 15 min', urgent: true });
    expect(lead(0).lead).toBe('Meeting now');
    expect(lead(-5).lead).toBe('Met 5 min ago');
    expect(dockLine({ stages: 5, meeting: { ...meeting, walk: null } }).sub).toBe('Tap to see it on the map');
    expect(dockLine({ stages: 5, meeting: { ...meeting, walk: null, place: 'Hotel lobby' } }).sub).toBe('Hotel lobby');
  });

  it('far away', () => {
    expect(dockLine({ stages: 5, next, far: '60 mi' })).toMatchObject({ cap: "You're 60 mi from the festival", title: 'Get directions' });
  });

  it('the next set: in, leave in, leave now, starting now', () => {
    const lead = (n: Partial<typeof next> | { walkMin: null; walk: null; inMin: number }) => dockLine({ stages: 5, next: { ...next, ...n } });
    expect(lead({})).toMatchObject({ cap: 'Next for you', lead: 'in 22 min', title: 'Neon Pulse', sub: 'Forest, 3 min walk' });
    expect(lead({ inMin: 14 }).lead).toBe('in 14 min');
    expect(lead({ inMin: 13 }).lead).toBe('leave in 10 min');
    expect(lead({ inMin: 9 })).toMatchObject({ lead: 'leave in 6 min', urgent: true });
    expect(lead({ inMin: 3 }).lead).toBe('Leave now');
    expect(lead({ inMin: 0 }).lead).toBe('Leave now');
    const still = { walkMin: null, walk: null };
    expect(lead({ ...still, inMin: 3 })).toMatchObject({ lead: 'in 3 min', sub: 'Forest, 10:15 PM' });
    expect(lead({ ...still, inMin: 0 }).lead).toBe('starting now');
  });

  it('over, not saved, no spots', () => {
    expect(dockLine({ stages: 5, overName: 'Demo Fest' })).toMatchObject({ cap: 'Demo Fest is over', title: 'See your Festival Wrap' });
    expect(dockLine({ stages: 5, save: { mb: 12 } })).toMatchObject({ cap: 'For when the signal goes', title: 'Save the map for offline', sub: '12 MB, works with no signal' });
    expect(dockLine({ stages: 5, save: { mb: null } }).sub).toBe('Works with no signal');
    expect(dockLine({ stages: 0, noSpots: true, dates: 'January 23 to 25' })).toMatchObject({ cap: 'January 23 to 25', title: 'Stage spots are not out yet', sub: 'They show here once announced' });
  });

  it('"Playing now" only while somebody plays, and "closest first" only with a position', () => {
    expect(dockLine({ stages: 8, playing: true, located: true })).toMatchObject({ cap: 'Playing now', title: '8 stages', sub: 'See who plays, closest first' });
    expect(dockLine({ stages: 1, playing: true })).toMatchObject({ title: '1 stage', sub: 'See who plays' });
    expect(dockLine({ stages: 8, dates: 'January 23 to 25' })).toMatchObject({ cap: 'January 23 to 25', sub: 'See stages and places' });
  });
});

describe('homeBounds', () => {
  const rectangle: Bounds = [[-87.64, 41.86], [-87.6, 41.9]];
  const at = (latitude: number, longitude = -87.62) => ({ latitude, longitude });

  it('opens on the pins, inside the rectangle of the organizer', () => {
    const b = homeBounds(rectangle, [at(41.87), at(41.88)])!;
    expect(b[0][1]).toBeLessThan(41.87);
    expect(b[1][1]).toBeGreaterThan(41.88);
    expect(b[1][1]).toBeLessThan(41.89);
  });

  it('uses the rectangle for no pin or one pin, and nothing when there is neither', () => {
    expect(homeBounds(rectangle, [])).toEqual(rectangle);
    expect(homeBounds(rectangle, [at(41.87)])).toEqual(rectangle);
    expect(homeBounds(null, [])).toBeNull();
  });

  it('never opens closer than 250 m', () => {
    const two = homeBounds(null, [at(41.87), at(41.87)])!;
    expect((two[1][1] - two[0][1]) * 111_320).toBeGreaterThanOrEqual(249);
  });

  it('shows pins outside an old rectangle', () => {
    expect(homeBounds(rectangle, [at(42), at(42.01)])![1][1]).toBeGreaterThan(42);
    expect(homeBounds(rectangle, [at(41.88), at(41.95)])![1][1]).toBeGreaterThan(41.95);
  });
});
