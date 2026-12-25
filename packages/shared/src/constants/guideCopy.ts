/**
 * guideCopy.ts: the titles, bodies and buttons of the guide where no arrow shows. The words that follow the arrow are in
 * utils/guideWords.ts. Import it by its own path (`@festie/shared/constants/guideCopy`); it is not in the barrel, so the
 * start of the web app never loads it.
 */
import type { GuideKind } from '../utils/guide';
import { distanceLabel, type Units } from '../utils/guideWords';
import { FIND_FRIEND_COPY } from './config';
import { RETRY_LABEL } from './retryCopy';

export const GUIDE_BUTTON = {
  guide: 'Guide me',
  change: 'Change place',
  end: 'End',
  done: 'Done',
  map: 'Map',
  arrow: 'Arrow',
  lookingForYou: FIND_FRIEND_COPY.nudge,
  call911: 'Call 911',
  openSettings: 'Open Settings',
  turnOnLocation: 'Turn on location',
  tryAgain: RETRY_LABEL,
  directions: 'Get directions',
  /** "I see it": sets the direction by hand from a place in sight. */
  faceIt: (name: string) => `See ${name}? Face it and tap`,
} as const;

/** One state without an arrow. `button` is its first button. */
export interface GuideMessage {
  title: string;
  body: string;
  button: string;
}

const STILL_ON_MAP = 'Your map still shows where it is.';

export const GUIDE_MESSAGE = {
  finding: (name: string): GuideMessage => ({
    title: 'Finding you',
    body: `Works without signal. ${name} is ready.`,
    button: GUIDE_BUTTON.change,
  }),
  noFix: (): GuideMessage => ({
    title: 'No GPS here',
    body: 'Move into the open, away from walls and roofs.',
    button: GUIDE_BUTTON.tryAgain,
  }),
  noPermission: (name: string): GuideMessage => ({
    title: 'Location permission needed',
    body: `Festie needs your location to guide you to ${name}. ${STILL_ON_MAP}`,
    button: GUIDE_BUTTON.openSettings,
  }),
  locationOff: (name: string): GuideMessage => ({
    title: 'Location is off',
    body: `Turn it on and the arrow points to ${name}. ${STILL_ON_MAP}`,
    button: GUIDE_BUTTON.turnOnLocation,
  }),
  far: (distanceM: number, units: Units): GuideMessage => ({
    title: `You’re ${distanceLabel(distanceM, units)} away`,
    body: 'The arrow helps once you are at the festival.',
    button: GUIDE_BUTTON.directions,
  }),
  /** A meeting spot that has a name but no position. */
  noSpot: (name: string): GuideMessage => ({
    title: 'No spot on the map',
    body: `“${name}” has a name but no place yet. Someone in your crew can add it.`,
    button: GUIDE_BUTTON.change,
  }),
} as const;

/**
 * The target went away while you walked. `lostContact` is true when a friend's position only got too old
 * (liveLocationStore.lostContact): then nobody chose to stop, so the words may not say so.
 */
export function goneMessage(kind: GuideKind, name: string, lostContact = false): GuideMessage {
  if (kind === 'peer') {
    return {
      title: lostContact ? `Lost contact with ${name}` : `${name} stopped sharing`,
      body: 'You can still tell them you are looking.',
      button: GUIDE_BUTTON.lookingForYou,
    };
  }
  return kind === 'sos'
    ? { title: 'SOS cleared', body: `The SOS from ${name} is no longer active.`, button: GUIDE_BUTTON.change }
    : { title: `${name} is gone from the map`, body: 'Someone removed it. Pick another place.', button: GUIDE_BUTTON.change };
}
