// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * mapCopy.ts — every word of the festival map's marks, dock, card, list and crew view, so the phone and the web say
 * the same. It imports types only: the map page inside the phone's WebView bundles it. Import it by its own path
 * (`@festie/shared/constants/mapCopy`); it is not in the barrel, so the start of the apps never loads it.
 */

import type { AmenityType } from '../types/domain';

const RIGHT_TO_LEFT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
/**
 * A name inside a longer line. A right-to-left name else pulls the number after it to its other side, and "3 min walk"
 * reads "min walk 3". Not for words that are saved or shared: it adds two invisible characters.
 */
export const isolate = (name: string) => (RIGHT_TO_LEFT.test(name) ? `\u2068${name}\u2069` : name);

export type TileKey = 'crew' | 'water' | 'toilet' | 'medical' | 'exit' | 'food' | 'charging' | 'info' | 'atm' | 'list';

export const TILE_LABEL: Record<TileKey, string> = {
  crew: 'Crew',
  water: 'Water',
  toilet: 'Restrooms',
  medical: 'First aid',
  exit: 'Way out',
  food: 'Food',
  charging: 'Charging',
  info: 'Info',
  atm: 'ATM',
  list: 'List',
};

export const TILE_VALUE = {
  spots: (n: number) => (n === 1 ? '1 spot' : `${n} spots`),
  askStaff: 'Ask staff',
  live: (n: number) => (n > 0 ? `${n} live` : 'None live'),
  sharing: 'Sharing',
  noCrew: 'Add',
  guest: 'Sign in',
  stages: 'Stages',
  named: (n: number) => (n > 0 ? `${n} named` : 'Not out yet'),
  stageCount: (n: number) => (n === 1 ? '1 stage' : `${n} stages`),
  all: 'All',
} as const;

interface PlaceWords {
  /** The name of the kind, and of a place without a name of its own. */
  type: string;
  one: string;
  many: string;
  /** Over the row with the next one by distance. */
  next: string;
  /** Over the row with the closest one, while a farther one is open. */
  closest: string;
}

export const PLACE_WORDS: Record<AmenityType, PlaceWords> = {
  water: { type: 'Water', one: 'water spot', many: 'water spots', next: 'Next closest water', closest: 'Closest water' },
  toilet: { type: 'Restrooms', one: 'restroom', many: 'restrooms', next: 'Next closest restrooms', closest: 'Closest restrooms' },
  medical: { type: 'First aid', one: 'first aid tent', many: 'first aid tents', next: 'Another first aid tent', closest: 'Closest first aid tent' },
  exit: { type: 'Exit', one: 'way out', many: 'ways out', next: 'Another way out', closest: 'Closest way out' },
  entrance: { type: 'Entrance', one: 'gate', many: 'gates', next: 'Another gate', closest: 'Closest gate' },
  food: { type: 'Food', one: 'food spot', many: 'food spots', next: 'Next closest food', closest: 'Closest food' },
  charging: { type: 'Charging', one: 'charging spot', many: 'charging spots', next: 'Next closest', closest: 'Closest' },
  info: { type: 'Info', one: 'info point', many: 'info points', next: 'Next closest', closest: 'Closest' },
  atm: { type: 'ATM', one: 'ATM', many: 'ATMs', next: 'Next closest', closest: 'Closest' },
};

/** The one line under the tiles. */
export const LINE_COPY = {
  sos: 'SOS from your crew',
  sosTap: 'Tap to see where',
  sosNoPlace: 'Location not sent yet',
  placing: 'New meeting point',
  placingHow: 'Tap the map where you want to meet',
  denied: 'Location permission needed',
  openSettings: 'Open Settings',
  deniedWhy: 'To see walk times and your own dot',
  noFix: 'No GPS here',
  tryAgain: 'Try again',
  noFixHow: 'Move into the open first',
  rough: 'Rough location only',
  roughHow: 'Turn on precise location',
  meetIn: (words: string) => `Meet in ${words}`,
  meetNow: 'Meeting now',
  metAgo: (minutes: number) => `Met ${minutes} min ago`,
  meetTap: 'Tap to see it on the map',
  far: (distance: string) => `You're ${distance} from the festival`,
  directions: 'Get directions',
  directionsHow: 'Opens your maps app',
  next: 'Next for you',
  startsIn: (words: string) => `in ${words}`,
  startsNow: 'starting now',
  leaveIn: (minutes: number) => `leave in ${minutes} min`,
  leaveNow: 'Leave now',
  over: (festival: string) => `${festival} is over`,
  wrap: 'See your Festival Wrap',
  wrapWhat: 'Your nights, sets and crew',
  save: 'For when the signal goes',
  saveTitle: 'Save the map for offline',
  saveSize: (mb: number | null) => (mb === null ? 'Works with no signal' : `${mb} MB, works with no signal`),
  noSpots: 'Stage spots are not out yet',
  noSpotsWhen: 'They show here once announced',
  now: 'Playing now',
  nowHow: 'See who plays, closest first',
  nowHowNoFix: 'See who plays',
  quietHow: 'See stages and places',
} as const;

export const CARD_COPY = {
  walk: (minutes: string) => `${minutes} walk`,
  away: (distance: string) => `${distance} away`,
  about: (distance: string) => `About ${distance}`,
  howFar: 'Turn on location to see how far',
  finding: 'Finding you…',
  by: (stage: string) => `by ${stage}`,
  nowLead: 'Now',
  nextLead: 'Next',
  until: (clock: string) => `until ${clock}`,
  noTimes: 'Set times are not out yet',
  noMore: 'No more sets here today',
  here: (names: readonly string[]) => {
    if (names.length === 1) return `${names[0]} is here`;
    if (names.length === 2) return `${names[0]} and ${names[1]} are here`;
    return `${names[0]}, ${names[1]} and ${names.length - 2} more are here`;
  },
  live: 'live',
  liveNow: 'live now',
  lastSeen: (age: string) => `Seen ${age} ago`,
  sentSos: (age: string | null) => (age ? `Sent an SOS ${age} ago` : 'Sent an SOS just now'),
  yourSos: 'Your SOS',
  battery: (percent: number) => `Battery ${percent}%`,
  lowPower: 'Low power',
  onTheMap: (n: number, words: { one: string; many: string }) => `${n} ${n === 1 ? words.one : words.many} on the map`,
  findClosest: 'Turn on location to find the closest',
  noAid: 'No first aid is mapped',
  askStaff: 'Ask any staff member',
  call911: 'Call 911',
  meetAt: (clock: string) => `Meet at ${clock}`,
  metAt: (clock: string) => `Met at ${clock}`,
  meetNoTime: 'Meeting point, no time set',
  noSpotYet: 'Not on the map yet',
  guide: 'Guide me',
  turnOn: 'Turn on location',
  meetHere: 'Meet here',
  meetHereFull: 'Meet the crew here',
  useMySpot: 'Use my spot',
} as const;

export const CREW_COPY = {
  title: 'Your crew',
  group: (n: number, where: string) => `${n === 1 ? '1 friend' : `${n} friends`} ${where || 'here'}`,
  needsHelp: (names: string, count = 1) => `${names} ${count > 1 ? 'need' : 'needs'} help`,
  sharing: 'Sharing your spot',
  paused: 'Sharing paused',
  left: (words: string) => `${words} left`,
  stop: 'Stop',
  share: 'Share my live location',
  newSpot: 'Meeting point',
  newSpotFull: 'Add meeting point',
  noneLive: 'No one is sharing right now',
} as const;

export const LIST_COPY = {
  sos: 'SOS',
  stages: 'Stages',
  friends: 'Friends',
  meets: 'Meeting points',
  zones: 'Areas',
  places: 'Places',
  now: (artist: string) => `Now: ${artist}`,
  next: (when: string, artist: string) => `${when}: ${artist}`,
  noSpotYet: 'Spot not announced yet',
  meetNoTime: 'Meeting point',
  noGo: 'No-go',
  area: 'Area',
  from: (distance: string, stage: string) => `${distance} of ${stage}`,
} as const;

/** Header, buttons and notes round the map. */
export const MAP_NOTE = {
  offline: 'Offline',
  offlineSaved: 'Offline, map saved',
  streetsNeedSignal: 'Streets need signal',
  showFestival: 'Show festival',
  whereAmI: 'Where am I?',
  openList: 'Open the list',
  showLess: 'Show less',
  savedEnds: 'Saved map ends here',
  mapEnds: 'Map ends here',
  credits: 'Map credits',
} as const;

const andList = (names: readonly string[]) =>
  names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/** The words on and behind the marks. The `...Name` functions are the full names for a screen reader. */
export const MARK_COPY = {
  now: 'Now',
  meet: 'Meet',
  you: 'You',
  aroundHere: 'Around here',
  /** The red plate of an SOS: every name while they fit, then a count. */
  sosPlate: (names: readonly string[]) =>
    names.length > 2 ? `${names[0]}, ${names[1]} +${names.length - 2}` : names.join(' and '),
  sosName: (names: readonly string[]) => `SOS from ${andList(names)}`,
  stageName: (s: { label: string; now?: { artist: string; until: string }; next?: { artist: string; at: string } }) => {
    if (s.now) return `${s.label}. Playing now: ${s.now.artist}, until ${s.now.until}`;
    return s.next ? `${s.label}. Next: ${s.next.artist} at ${s.next.at}` : s.label;
  },
  meetName: (label: string, clock?: string) => `Meeting point: ${label}${clock ? `, meet at ${clock}` : ''}`,
  friendName: (name: string, age?: string | null) => `${name}, ${age ? CARD_COPY.lastSeen(age) : CARD_COPY.live}`,
  groupName: (names: readonly string[]) => `${names.length} friends here: ${names.join(', ')}`,
  placeName: (type: string, label: string) => (label === type ? type : `${type}: ${label}`),
  placesName: (n: number, many: string) => `${n} ${many}`,
  venueName: (label: string) => `${label}, around here. Exact spots are not announced yet.`,
  /** Null while the phone does not say how good the fix is. */
  selfName: (accuracy: string | null) => (accuracy ? `You are here, accurate to about ${accuracy}` : 'You are here'),
} as const;
