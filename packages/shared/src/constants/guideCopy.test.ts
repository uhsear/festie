import { describe, expect, it } from 'vitest';
import { useLiveLocationStore } from '../stores/liveLocationStore';
import type { SosEntry } from '../types/domain';
import { guideTargets } from '../utils/guideTargets';
import { goneMessage, GUIDE_BUTTON, GUIDE_MESSAGE } from './guideCopy';

/** One row of the state table for each case. The states with a direction are in utils/guideWords.test.ts. */
describe('every state without an arrow', () => {
  it('finding you, then no position', () => {
    expect(GUIDE_MESSAGE.finding('meeting-point', 'The big cactus')).toEqual({ title: 'Finding you', body: 'Works without signal. The big cactus is ready.', button: 'Change place' });
    expect(GUIDE_MESSAGE.noFix()).toEqual({ title: 'No GPS here', body: 'Move into the open, away from walls and roofs.', button: 'Try again' });
  });
  it('no permission, and location off on the phone', () => {
    expect(GUIDE_MESSAGE.noPermission('stage', 'Mesa')).toEqual({
      title: 'Location permission needed', body: 'Festie needs your location to guide you to Mesa. Your map still shows where it is.', button: 'Open Settings',
    });
    expect(GUIDE_MESSAGE.locationOff('stage', 'Mesa')).toEqual({
      title: 'Location is off', body: 'Turn it on and the arrow points to Mesa. Your map still shows where it is.', button: 'Turn on location',
    });
  });
  it('only approximate location: the way out is a setting, not the open air', () => {
    expect(GUIDE_MESSAGE.preciseOff()).toEqual({
      title: 'Precise location is off',
      body: 'Festie knows only your rough area, so it cannot point the way. Turn on precise location for Festie.',
      button: 'Open Settings',
    });
  });
  it.each(['peer', 'sos'] as const)('promises no live position of a %s without signal, and calls no person "it"', (kind) => {
    expect(GUIDE_MESSAGE.finding(kind, 'Maya').body).toBe('Maya’s last known spot is ready. Updates need signal.');
    expect(GUIDE_MESSAGE.noPermission(kind, 'Maya').body).toBe('Festie needs your location to guide you to Maya. Your map still shows their last known spot.');
    expect(GUIDE_MESSAGE.locationOff(kind, 'Maya').body).toBe('Turn it on and the arrow points to Maya. Your map still shows their last known spot.');
  });
  it('far from the festival, in the unit of the phone', () => {
    expect(GUIDE_MESSAGE.far(96_560, 'imperial')).toEqual({ title: 'You’re 60 mi away', body: 'The arrow helps once you are at the festival.', button: 'Get directions' });
    expect(GUIDE_MESSAGE.far(96_560, 'metric').title).toBe('You’re 97 km away');
  });
  it('a meeting spot without a position', () => {
    expect(GUIDE_MESSAGE.noSpot('By the Ferris wheel')).toEqual({
      title: 'No spot on the map', body: '“By the Ferris wheel” has a name but no place yet. Someone in your crew can add it.', button: 'Change place',
    });
  });
  it('a target that goes away while you walk', () => {
    expect(goneMessage('peer', 'Maya', false)).toEqual({ title: 'Maya stopped sharing', body: 'You can still tell them you are looking.', button: 'Looking for you' });
    expect(goneMessage('peer', 'Maya', true).title).toBe('Lost contact with Maya');
    expect(goneMessage('meeting-point', 'The big cactus', false).title).toBe('The big cactus is gone from the map');
  });
  it('an SOS that loses its position while it is active, and one that ends', () => {
    const store = useLiveLocationStore.getState;
    const raise = (over: Partial<SosEntry>) => store().applySos({ crewId: 'c1', userId: 'theo', username: 'Theo', raisedAt: '2027-04-11T01:00:00Z', ...over });
    const targets = () => guideTargets({
      stagePins: [], amenityPins: [], zones: [], meetingPoints: [], peers: {}, sos: store().activeSosList, members: [], selfUserId: 'me', blockedUserIds: [],
      sets: [], days: [], nowMs: Date.parse('2027-04-11T01:02:00Z'),
    });
    const gone = () => goneMessage('sos', 'Theo', store().activeSosList.some((s) => s.userId === 'theo'));
    store().reset();
    raise({ position: { lat: 28.5, lng: -81.4, accuracy: 8, capturedAt: '2027-04-11T01:00:00Z' } });
    expect(targets()).toHaveLength(1);
    // The server takes a second raise, and a missed check-in raises one too, both without a position.
    raise({ raisedAt: '2027-04-11T01:01:00Z' });
    expect(targets()).toEqual([]);
    expect(gone()).toEqual({ title: 'No position for Theo now', body: 'The SOS is still active. Keep looking and call them.', button: 'Change place' });
    store().clearSos('theo');
    // It also ends by itself after an hour, so the words name nobody who ended it.
    expect(gone()).toEqual({ title: 'SOS ended', body: 'The SOS from Theo is no longer active.', button: 'Change place' });
  });
  it('has the other buttons of the table', () => {
    expect(GUIDE_BUTTON).toMatchObject({ guide: 'Guide me', end: 'End', done: 'Done', map: 'Map', arrow: 'Arrow', call911: 'Call 911' });
    expect(GUIDE_BUTTON.faceIt('Hollow')).toBe('See Hollow? Face it and tap');
  });
});
