/**
 * guideCopy.ts: the titles, bodies and buttons of the guide where no arrow shows. The words that follow the arrow are in
 * utils/guideWords.ts. Import it by its own path (`@festie/shared/constants/guideCopy`); it is not in the barrel, so the
 * start of the web app never loads it.
 */
import type { GuideKind } from '../utils/guide';
import { distanceLabel, FINDING_YOU, isPerson, type Units } from '../utils/guideWords';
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

/** A person moves on, so the map shows only where they were. */
const stillOnMap = (kind: GuideKind): string => `Your map still shows ${isPerson(kind) ? 'their last known spot' : 'where it is'}.`;

export const GUIDE_MESSAGE = {
  finding: (kind: GuideKind, name: string): GuideMessage => ({
    title: FINDING_YOU,
    // A place is saved on the phone. News of a friend or an SOS comes over the network.
    body: isPerson(kind) ? `${name}’s last known spot is ready. Updates need signal.` : `Works without signal. ${name} is ready.`,
    button: GUIDE_BUTTON.change,
  }),
  noFix: (): GuideMessage => ({
    title: 'No GPS here',
    body: 'Move into the open, away from walls and roofs.',
    button: GUIDE_BUTTON.tryAgain,
  }),
  /** Location is allowed, but only approximate. acceptFix() drops every such fix, so no walk into the open helps. */
  preciseOff: (): GuideMessage => ({
    title: 'Precise location is off',
    body: 'Festie knows only your rough area, so it cannot point the way. Turn on precise location for Festie.',
    button: GUIDE_BUTTON.openSettings,
  }),
  noPermission: (kind: GuideKind, name: string): GuideMessage => ({
    title: 'Location permission needed',
    body: `Festie needs your location to guide you to ${name}. ${stillOnMap(kind)}`,
    button: GUIDE_BUTTON.openSettings,
  }),
  locationOff: (kind: GuideKind, name: string): GuideMessage => ({
    title: 'Location is off',
    body: `Turn it on and the arrow points to ${name}. ${stillOnMap(kind)}`,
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
 * The target went away while you walked. `onlyPosition` is true when nobody ended it and only the position is missing. It
 * has no default, because the wrong words can stop a person who is on the way to help. Read it from the live store:
 * - a friend: `lostContact` has them, so their position only got too old.
 * - an SOS: `activeSosList` still has it. A second raise or a missed check-in can come without a position.
 * - a place: false.
 */
export function goneMessage(kind: GuideKind, name: string, onlyPosition: boolean): GuideMessage {
  if (kind === 'peer') {
    return {
      title: onlyPosition ? `Lost contact with ${name}` : `${name} stopped sharing`,
      body: 'You can still tell them you are looking.',
      button: GUIDE_BUTTON.lookingForYou,
    };
  }
  if (kind === 'sos') {
    return onlyPosition
      ? { title: `No position for ${name} now`, body: 'The SOS is still active. Keep looking and call them.', button: GUIDE_BUTTON.change }
      // An SOS also ends by itself after an hour, so the words name nobody who ended it.
      : { title: 'SOS ended', body: `The SOS from ${name} is no longer active.`, button: GUIDE_BUTTON.change };
  }
  return { title: `${name} is gone from the map`, body: 'Someone removed it. Pick another place.', button: GUIDE_BUTTON.change };
}
