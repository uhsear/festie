import { describe, expect, it } from 'vitest';
import { goneMessage, GUIDE_BUTTON, GUIDE_MESSAGE } from './guideCopy';

/** One row of the state table for each case. The states with a direction are in utils/guideWords.test.ts. */
describe('every state without an arrow', () => {
  it('finding you, then no position', () => {
    expect(GUIDE_MESSAGE.finding('The big cactus')).toEqual({ title: 'Finding you', body: 'Works without signal. The big cactus is ready.', button: 'Change place' });
    expect(GUIDE_MESSAGE.noFix()).toEqual({ title: 'No GPS here', body: 'Move into the open, away from walls and roofs.', button: 'Try again' });
  });
  it('no permission, and location off on the phone', () => {
    expect(GUIDE_MESSAGE.noPermission('Mesa')).toEqual({
      title: 'Location permission needed', body: 'Festie needs your location to guide you to Mesa. Your map still shows where it is.', button: 'Open Settings',
    });
    expect(GUIDE_MESSAGE.locationOff('Mesa')).toEqual({
      title: 'Location is off', body: 'Turn it on and the arrow points to Mesa. Your map still shows where it is.', button: 'Turn on location',
    });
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
    expect(goneMessage('peer', 'Maya')).toEqual({ title: 'Maya stopped sharing', body: 'You can still tell them you are looking.', button: 'Looking for you' });
    expect(goneMessage('peer', 'Maya', true).title).toBe('Lost contact with Maya');
    expect(goneMessage('sos', 'Theo')).toEqual({ title: 'SOS cleared', body: 'The SOS from Theo is no longer active.', button: 'Change place' });
    expect(goneMessage('meeting-point', 'The big cactus').title).toBe('The big cactus is gone from the map');
  });
  it('has the other buttons of the table', () => {
    expect(GUIDE_BUTTON).toMatchObject({ guide: 'Guide me', end: 'End', done: 'Done', map: 'Map', arrow: 'Arrow', call911: 'Call 911' });
    expect(GUIDE_BUTTON.faceIt('Hollow')).toBe('See Hollow? Face it and tap');
  });
});
