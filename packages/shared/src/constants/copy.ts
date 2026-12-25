import type { FestivalStatus } from '../utils/festivalTime';
import { settleUpLine } from '../utils/money';

/** Neutral icon keys for named concepts; web maps them to Lucide, mobile to Ionicons. */
export type ConceptIconKey =
  | 'nowNext' | 'jumpToNow' | 'picks' | 'wrap' | 'find' | 'homeBase' | 'meetUp' | 'emergencySpot';

/** One name per concept, shared by web and mobile. See docs/design/copy-voice.md. */
export const COPY = {
  nowNext: { name: 'Now & Next', short: 'Now', open: 'Open Now & Next', comingUp: 'Coming up', icon: 'nowNext' },
  jumpToNow: { label: 'Jump to now', a11y: 'Jump to now, scroll to the current time', icon: 'jumpToNow' },
  picks: {
    tab: 'Picks', title: 'My picks', filterA11y: 'Show only my picks',
    share: 'Share picks', shareByQr: 'Share by QR', shareOffline: 'Share offline',
    saveImage: 'Save image', printable: 'Download printable page', icon: 'picks',
    // Friend-picks bulk add: "plan" is not our word for your picked sets.
    addTheirs: 'Add their picks to my picks',
    addCount: (n: number) => `Add ${n} to my picks`,
    added: (n: number) => `Added ${n} ${n === 1 ? 'pick' : 'picks'}.`,
    undone: 'Undone. Your picks are back to how they were.',
  },
  wrap: {
    tab: 'Wrap', name: 'Festival Wrap', crewName: 'Crew Wrap', open: 'See your Festival Wrap',
    openNeutral: 'See the Festival Wrap',
    openCrew: 'See your Crew Wrap',
    hint: 'Your stats & top sets after the festival',
    ready: 'Festival Wrap ready', icon: 'wrap',
    pending: {
      title: 'Your Festival Wrap unlocks after the festival',
      description: "We'll put together your highlights the day after the festival ends.",
    },
    empty: {
      title: 'No sets in your Wrap',
      description: 'Mark the sets you saw and your Wrap fills in.',
      cta: 'Add sets I caught',
    },
    emptyEnded: {
      title: 'No sets in your Wrap',
      description: "You didn't pick or mark any sets at this festival.",
      cta: 'See the Crew Wrap',
    },
    moneyHint: 'Adds what the crew spent and who paid the most.',
  },
  find: { name: 'Find', action: 'Find your crew', icon: 'find' },
  homeBase: {
    name: 'Home Base', set: 'Set Home Base', edit: 'Edit Home Base',
    hint: "Your crew's main meeting spot. Only the crew owner can change it.", icon: 'homeBase',
    planBLabel: 'Plan B (optional)', planBPlaceholder: 'Here at the top of each hour',
  },
  crewLock: {
    label: 'Lock crew',
    hintOff: 'Stops new people joining with the invite.',
    hintOn: 'No one new can join. Turn off to let them in.',
    lockedLine: 'Locked. Not taking new members.',
    locked: 'Crew locked',
    unlocked: 'Crew unlocked',
    failed: "Couldn't change the lock. Try again.",
  },
  crewReform: {
    action: 'Take this crew to another festival',
    busy: 'Starting…',
    sheetTitle: 'Choose a festival',
    submit: 'Start crew',
  },
  meetingPoint: {
    one: 'Meeting point', many: 'Meeting points', add: 'New meeting point', edit: 'Edit meeting point',
    noTime: 'no time', loadFailed: "Couldn't load meeting points.",
    showingSaved: 'Showing your saved meeting points.',
  },
  auth: {
    signIn: 'Sign in', signingIn: 'Signing in…', createAccount: 'Create account',
    creatingAccount: 'Creating account…', signOut: 'Sign out',
    /** `unsent` counts queued and failed changes: sign-out deletes both. */
    signOutConfirm: (unsent: number): string =>
      `Are you sure you want to sign out?${unsent ? ` ${unsent} unsent ${unsent === 1 ? 'change' : 'changes'} will be lost.` : ''}`,
    signInRequired: 'Sign in required',
  },
  crewPickAdded: {
    added: (name: string): string => `Added ${name}.`,
    addedClash: (name: string, others: string[]): string => `Added ${name}. ${clashesWith(others)}.`,
    failed: "Couldn't add the pick. Try again.",
    undoFailed: "Couldn't undo. Try again.",
  },
  clash: {
    one: 'Schedule clash', badge: 'Clash', filter: 'Clashes', none: 'No clashes',
    gridHint: 'Clashes with another of your picks',
    tight: 'Tight change', suggested: 'Suggested', split: 'Split',
    chooseKeep: 'Choose which to keep',
    /** Header meta for a clash of three or more sets: the overlap is the longest pair, not the whole group. */
    manyOverlap: (count: number, longest: string) => `${count} sets overlap, up to ${longest}`,
    splitPlanned: 'Split planned', clearPlan: 'Clear plan', undo: 'Undo',
    failed: "Couldn't update your picks. Try again.",
    noneBody: "None of your picks clash. You're all set.",
  },
  myDay: {
    name: 'My day', byPriority: 'By priority', allPicks: 'All picks', unscheduled: 'Time not announced',
    free: (min: string) => `${min} free`,
    walk: (min: number, stage: string) => `${min} min walk from ${stage}`,
    meet: (label: string) => `Meet: ${label}`,
  },
  planLists: {
    reminders: 'Reminders', notes: 'Notes',
    remindersEmptyTitle: 'No reminders yet', remindersEmptyBody: 'Open a set and use Remind me before it starts.',
    notesEmptyTitle: 'No notes yet', notesEmptyBody: 'Open a set and add a note. It shows here.',
  },
  grid: {
    zoomIn: 'Zoom in', zoomInHint: 'Show less of the day, larger',
    zoomOut: 'Zoom out', zoomOutHint: 'Show more of the day',
    zoomLevelOf: 'Zoom {step} of {total}',
    zoomButtonsHint: 'Shows the zoom buttons',
    shareImageA11y: 'Share grid as image',
    lockScreenImageA11y: 'Lock screen image', lockScreenImageHint: 'Open your picks as a lock screen image',
    lockScreenImageBody: 'Make a wallpaper of the schedule, sized for your phone.',
    noSetsTitle: 'No sets scheduled for this day', noSetsBody: 'Try switching days above to find scheduled sets.',
    stagesFilteredTitle: 'All stages are filtered out', stagesFilteredBody: 'Tap a stage above to show it on the grid.',
    showAllStages: 'Show all stages',
    noStagesTitle: 'No stages yet', noStagesBody: "This festival hasn't set up its stages. Cards view lists every set.",
    timesOffTitle: "These set times don't look right",
    timesOffBody: "The grid can't draw this day. Cards view lists every set.",
    openCards: 'Open Cards view',
    chooseFestival: 'Choose a festival on the Lineup tab to see the schedule grid.',
    holdToPick: 'Hold a set to pick', swipeAndHold: 'Swipe for stages · Hold a set to pick',
    holdHint: 'Hold to change your pick', clearPick: 'Clear pick',
    tbaTitle: "Set times aren't out yet",
    tbaSectionTitle: 'Times not announced yet',
    tbaBody: "Here's who plays each stage. Pick sets now. They move onto the grid when times are published.",
    stageUnknown: 'Stage not set',
    noDaysBody: 'The schedule has not been posted yet. Check back soon.',
    shareGridDialogTitle: 'Share your Festie grid',
    regionLabel: 'Schedule grid',
    legendSummary: 'Legend',
    legendMust: 'Must See (your pick)', legendWant: 'Want to See (your pick)', legendMaybe: 'Maybe (your pick)',
    legendCrew: 'Crew pick: a friend in your crew picked this set',
    legendClashMinutes: 'Minutes your picks overlap, beside the title',
    legendNow: 'Current time',
    gridLabel: 'Festival schedule grid: stages as columns, time as rows',
    title: 'Grid', nowPill: 'NOW', noSetsToday: 'No sets today',
    showAnotherDay: 'Show another day',
    scheduleErrorTitle: "Couldn't load the schedule",
    scheduleView: 'Schedule view',
    upNextIn: 'Up next in',
    stagesLabel: 'Stages',
    tbaOrphanTitle: 'Stage not set yet',
    tbaNoEndTitle: 'End times not announced yet', tbaSomeTimesTitle: 'Some times not announced yet',
    lineupNotOutTitle: "The lineup isn't out yet", lineupNotOutBody: 'Check back once the festival publishes it.',
    imageFailedFallback: "Couldn't make the image. Sharing text instead.",
  },
  artistSheet: { empty: 'No links or genres for this artist yet.' },
  /** Controls on the schedule screens (Cards, Timeline, Grid), shared by web and mobile. */
  schedule: {
    searchShow: 'Search the lineup', searchHide: 'Cancel search',
    filtersShow: 'Show filters', filtersHide: 'Hide filters',
    filtersLocked: 'Filters on. Clear them to close the panel',
    searchPlaceholder: 'Search artists or stages',
    myPicks: 'My picks',
    allStages: 'All stages', daysGoing: "Only show the days I'm going",
    groupBy: 'Group by', groupBySets: 'Group sets by',
    clearAll: 'Clear all', clearAllFilters: 'Clear all filters',
    liveNow: 'live now', thisDay: 'this day',
    setCount: (n: number) => `${n} ${n === 1 ? 'set' : 'sets'}`,
  },
  /** Builders for schedule labels, kept out of `grid` so its strings stay plain text. */
  scheduleLabels: {
    earlierToday: (n: number) => `Earlier today (${n})`,
    earlierTodayA11y: (n: number, open: boolean) => `Earlier today (${n}), ${open ? 'hide' : 'show'} sets that ended earlier`,
    upNextA11y: (eta: string, name: string) => `Up next in ${eta}: ${name}`,
    stagesShown: (n: number, total: number) => `${n} of ${total} stages`,
    /** Starts with the visible label, so Voice Control still matches it. */
    filterByStageA11y: (label: string) => `${label}, filter by stage`,
    stagePosition: (i: number, n: number) => `Stage ${i} of ${n}`,
    switchFestivalA11y: (name: string) => `${name}. Switch festival`,
    lateNight: 'Late',
    cellA11y: (title: string, stage: string, start: string, end?: string) => `${title} at ${stage}, ${start}${end ? ` to ${end}` : ''}`,
  },
  alsoPlays: {
    heading: 'Also plays',
    row: (when: string) => `Also plays ${when}`,
    pickToo: 'Pick this one too',
    pickTooA11y: (artist: string, when: string) => `Pick ${artist} ${when} too`,
    picked: 'In your picks',
    catchInstead: (artist: string, day: string) => `Catch ${artist} on ${day} instead`,
    catchInsteadA11y: (artist: string, when: string) =>
      `Catch ${artist} ${when} instead, and remove this set from your picks`,
    caught: (artist: string, when: string) => `Catching ${artist} ${when} instead.`,
    gone: 'That other set is no longer free. Pick another fix.',
  },
  setContext: {
    // 'That night' was wrong for a 6 AM set, and the section lists the stage's neighbouring sets, not the night.
    stageHeading: (stage: string) => (stage ? `Also on ${stage}` : 'Also on this stage'),
    before: 'Before',
    after: 'After',
    overlapHeading: 'Playing at the same time',
    overlapSeeAll: (total: number) => `See all ${total}`,
    overlapSeeAllA11y: (total: number) => `See all ${total} sets playing at the same time`,
    openA11y: (artist: string, stage: string, time: string, lead?: string) =>
      `${lead ? `${lead}: ` : ''}${artist}, ${stage}, ${time}. Open this set.`,
  },
  festivalLoad: {
    errorTitle: "Couldn't load festivals", errorBody: 'Check your connection, then try again.',
    offlineTitle: "You're offline", offlineBody: 'Festivals load once you\'re back online.',
    retry: 'Try again', noneTitle: 'No festival selected', noneCta: 'Choose a festival',
    noneBody: "Pick a festival to see what's on now, where your crew is, and where you meet.",
  },
  /** The wrap-up card before the balance is known; "all settled up" is only true once it loaded. */
  wrapUp: { checking: 'Checking your balance', failed: "Couldn't load your balance. Check Money on the Crew tab." },
  status: { playing: 'Playing', liveLocation: 'Live' },
  session: { signedOut: 'You were signed out on this device. Sign in again to continue.' },
  /** The unknown-route screen on web (page and route boundary) and mobile. */
  notFound: {
    title: 'Page not found',
    description: 'That link does not match anything in Festie. It may have moved, or the address has a typo.',
    cta: 'Back to the schedule',
  },
  boot: { offline: 'Opening your saved plan', restoring: 'Restoring your saved data', waiting: 'Getting Festie ready' },
  /** A set card with no stage or time yet, a checklist day with no date, and the group that holds the cards for acts with no set. */
  tba: { stage: 'Stage TBA', time: 'Time TBA', day: 'Day TBA', dayAndTime: 'Day and time TBA', group: 'Stage and time TBA',
    /** Screen-reader label for the crew avatars on a set card. */
    crewPicked: (n: number) => `${n} crew member${n === 1 ? '' : 's'} picked this`,
  },
} as const;

export const FESTIVAL_STATUS_LABEL: Record<FestivalStatus, string> = {
  upcoming: 'Upcoming', ongoing: 'Happening now', past: 'Past',
};

/** Standing line for the wrap-up card: the balance once known, otherwise a neutral line. */
export const wrapUpBalanceLine = (balance: number | null, failed: boolean): string =>
  balance !== null ? settleUpLine(balance) : failed ? COPY.wrapUp.failed : COPY.wrapUp.checking;

export const signInTo = (what: string): string => `Sign in to ${what}.`;
export const clashCount = (n: number): string => (n === 1 ? COPY.clash.one : `${n} schedule clashes`);
/** The one minutes numeral that sits beside the hatch stripe, e.g. "25m". */
export const clashMinutes = (n: number): string => `${Math.max(0, Math.round(n))}m`;
export const clashChip = (n: number): string => (n === 1 ? '1 clash' : `${n} clashes`);
// Starts with the chip's visible text so the accessible name contains it (WCAG 2.5.3).
export const clashChipA11y = (n: number): string =>
  n === 1 ? '1 clash. Open it in Picks.' : `${n} clashes. Open them in Picks.`;
export const planBLine = (text: string): string => `If we lose each other: ${text}`;
export const meetingPointEditedBy = (name: string, was: string): string => `Edited by ${name}, was ${was}`;
export const meetingPointEditedNoName = (was: string): string => `Edited, was ${was}`;
/**
 * Crew award wording. The server sends the kind and the count, never the words, so web and
 * mobile cannot drift. Positive phrasing only: no rank, no "least".
 */
const CREW_AWARD_COPY: Record<string, { one: string; many: string }> = {
  most_must_sees: { one: 'must-see', many: 'must-sees' },
  most_picks: { one: 'set planned', many: 'sets planned' },
  most_loved: { one: 'set rated Good or Fire', many: 'sets rated Good or Fire' },
  meeting_points: { one: 'meeting point set', many: 'meeting points set' },
  polls: { one: 'poll started', many: 'polls started' },
  packing: { one: 'item packed', many: 'items packed' },
  rides: { one: 'ride offered', many: 'rides offered' },
};

/**
 * Count-first, "31 sets planned": true even when the member does not have the crew's highest count.
 * Null for a kind this app does not know, so a newer server cannot crash an older app.
 */
export function crewAwardLabel(kind: string, count: number): string | null {
  const copy = Object.hasOwn(CREW_AWARD_COPY, kind) ? CREW_AWARD_COPY[kind] : undefined;
  return copy ? `${count} ${count === 1 ? copy.one : copy.many}` : null;
}
export const clashesWith = (names: string[]): string => `Clashes with ${names.join(', ')}`;

/** Inline clash prompt copy, shared by web and mobile ClashPrompt. */
export function clashPromptCopy(o: { hard: boolean; at: string | null; currentName: string; otherName: string }) {
  const when = o.at ? ` at ${o.at}` : '';
  return o.hard
    ? { title: `You have a clash${when}: keep one`,
        body: `Both ${o.currentName} and ${o.otherName} are Must See but overlap. Keep one and we'll clear the other.` }
    : { title: `2 sets${when}: keep one`,
        body: `${o.currentName} and ${o.otherName} overlap. Keep one and we'll clear the other.` };
}

/** Leave-at plan line under a clash: where to stay, when to walk, what is left of the second set. */
export function leaveAtCopy(o: {
  stayName: string; thenName: string; leaveAt: string; walk: string; catchFor: string;
}): string {
  const walk = o.walk === 'now' ? 'head over' : `walk about ${o.walk}`;
  return `Stay at ${o.stayName} until ${o.leaveAt}, ${walk}, catch the last ${o.catchFor} of ${o.thenName}.`;
}
export const leaveAtHardCopy = (overlapMin: number): string =>
  `Only ${overlapMin} min of overlap leaves too little for both after the walk. Keep one.`;

/** The two meeting-point kinds users choose from. Stored in the existing server enum. */
export const MEETING_POINT_KINDS = [
  { type: 'during', label: 'Meet-up', icon: 'meetUp' },
  { type: 'emergency', label: 'Emergency spot', icon: 'emergencySpot' },
] as const satisfies readonly { type: string; label: string; icon: ConceptIconKey }[];

/** Legacy types (pre-show, post-show, post-event, general) read as Meet-up. */
export function meetingPointKind(type: string) {
  return type === 'emergency' ? MEETING_POINT_KINDS[1] : MEETING_POINT_KINDS[0];
}

/** The calendar subscription link is a bearer link: web and mobile show the same warning. */
export const CALENDAR_LINK_COPY = {
  privacy: 'Anyone with this calendar link can see your picks. If it leaks, reset your links in More.',
  shareMessage: (festivalName: string) => `Add my ${festivalName} picks to your calendar`,
} as const;

/** One failure line for every share sheet that throws. A dismissed sheet is not a failure. */
export const SHARE_FAILED_COPY = "Couldn't share that. Try again.";

/** Share a festival's public page (T50), shared by the web picker and the mobile festival card. */
export const FESTIVAL_SHARE_COPY = {
  button: 'Share',
  a11y: (name: string) => `Share ${name}`,
  text: (name: string) => `${name} lineup and set times on Festie`,
  copied: 'Link copied',
  failed: "Couldn't share this festival. Try again.",
} as const;

/** Archived festivals: past festivals kept for good, read-only. The server sends the same `readOnly` sentence on a 409. */
export const ARCHIVE_COPY = {
  readOnly: 'This festival is archived and read-only.',
  banner: 'This festival has ended',
  bannerDetail: 'You can look back at the lineup, picks and Wrap. Nothing here can be changed.',
  pickerSection: 'Past festivals',
  pickerBack: 'Back to festivals',
  searchPast: 'Search past festivals',
  pickerEmpty: 'No past festivals yet.',
  pickerLoading: 'Loading past festivals',
} as const;

/** Discover the lineup (T42): co-picks, genre chips, the Discover row, follow and the set-times banner. */
export const DISCOVER_COPY = {
  alsoPicked: { heading: 'People who picked this also picked' },
  genres: {
    groupA11y: 'Filter by genre',
    clear: 'All genres',
    emptyTitle: (dayLabel: string): string => `Nothing in these genres on ${dayLabel}`,
  },
  row: {
    heading: 'More like your picks',
    sub: (genres: readonly string[]): string => {
      const [a, b, c] = genres;
      if (!a) return '';
      const list = !b ? a : !c ? `${a} and ${b}` : `${a}, ${b} and ${c}`;
      return `From the genres you pick most: ${list}`;
    },
  },
  follow: {
    follow: 'Follow',
    following: 'Following',
    followA11y: (festivalName: string): string => `Follow ${festivalName}`,
    unfollowA11y: (festivalName: string): string => `Stop following ${festivalName}`,
    followedToast: (festivalName: string): string =>
      `We'll tell you when ${festivalName} posts its lineup, days or set times.`,
    unfollowedToast: (festivalName: string): string => `Stopped following ${festivalName}.`,
    error: "Couldn't update. Try again.",
    notNow: 'Not now',
  },
  banner: {
    title: 'Set times are not out yet',
    // No act has a day yet, so days come before set times.
    daysTitle: 'Daily lineup and set times are not out yet',
    joined: "We'll tell you when they are.",
    guest: 'Follow to hear when they are.',
  },
  /** The festival picker badge: how far the schedule has come. A festival with no acts has none. */
  scheduleProgress: {
    times: 'Set times',
    days: 'Set times not out yet',
    lineup: 'Daily lineup not out yet',
  },
} as const;

// Genre words that are acronyms or have a fixed casing; every other word gets a capital first letter.
const GENRE_WORDS: Record<string, string> = { edm: 'EDM', dnb: 'DnB', 'r&b': 'R&B', uk: 'UK' };

/** One casing for a genre on every surface: each word capitalised, known acronyms kept as written. */
export const genreChipLabel = (genre: string): string =>
  genre.replace(/[^\s-]+/g, (word) => GENRE_WORDS[word.toLowerCase()] ?? word.charAt(0).toLocaleUpperCase() + word.slice(1));
