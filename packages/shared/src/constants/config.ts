import { Priority } from '../types/domain';

export const API_BASE = '/api/v1';

// ── Pick priority — shared data, no icon refs ──────────────────────────────

/** Neutral icon keys for pick priority; web maps to Lucide, mobile to Ionicons. */
export type PrioritySymbolKey = 'star' | 'heart' | 'circle';

/**
 * The one priority symbol set: every surface that shows a pick priority renders
 * this icon + label in this colour token. Never colour alone (DESIGN.md).
 */
export const PRIORITY_SYMBOLS: Record<
  Priority,
  { icon: PrioritySymbolKey; label: string; short: string; colorToken: 'priority-must' | 'priority-want' | 'priority-maybe' }
> = {
  must: { icon: 'star', label: 'Must See', short: 'Must', colorToken: 'priority-must' },
  'want-to-see': { icon: 'heart', label: 'Want to See', short: 'Want', colorToken: 'priority-want' },
  maybe: { icon: 'circle', label: 'Maybe', short: 'Maybe', colorToken: 'priority-maybe' },
};

/**
 * Short display label for each pick priority (used in badges, pills, and
 * compact UI). Full-length labels ("Must See" / "Want to See") live in
 * PRIORITY_LABELS below. Both web and mobile import from here.
 */
export const PRIORITY_LABEL: Record<Priority, string> = {
  must: PRIORITY_SYMBOLS.must.short,
  'want-to-see': PRIORITY_SYMBOLS['want-to-see'].short,
  maybe: PRIORITY_SYMBOLS.maybe.short,
};

/**
 * Ordered pick-priority option config. Icon refs are intentionally absent —
 * web uses Lucide components, mobile uses Ionicons names; keep those per-
 * platform. `sort` is the canonical display order (descending importance).
 *
 * Consumers:
 *   web  — PickBulkActions priority selector
 *   mobile — SetCardMobile PRIORITIES array (add `icon` per-platform)
 */
export const PRIORITY_OPTIONS: readonly {
  value: Priority;
  label: string;
  /** Short label — same as PRIORITY_LABEL[value]. */
  short: string;
  /** Display sort order: lower number renders first (must=0, want=1, maybe=2). */
  sort: number;
}[] = [
  { value: 'must', label: PRIORITY_SYMBOLS.must.label, short: PRIORITY_SYMBOLS.must.short, sort: 0 },
  { value: 'want-to-see', label: PRIORITY_SYMBOLS['want-to-see'].label, short: PRIORITY_SYMBOLS['want-to-see'].short, sort: 1 },
  { value: 'maybe', label: PRIORITY_SYMBOLS.maybe.label, short: PRIORITY_SYMBOLS.maybe.short, sort: 2 },
] as const;

// ── Crew activity feed ─────────────────────────────────────────────────────

/**
 * Human-readable verb labels for crew activity event types. Keyed by the
 * `type` column emitted by the server (crew_activity table). Missing keys
 * degrade gracefully: callers replace hyphens with spaces as a fallback.
 *
 * Single source for web ActivityTab + mobile CrewActivity.
 */
export const CREW_ACTIVITY_LABELS: Record<string, string> = {
  'member-joined': 'joined the crew',
  'member-left': 'left the crew',
  'member-kicked': 'was removed from the crew',
  'owner-changed': 'changed the crew owner',
  'poll-closed': 'ended a poll',
  'meeting-point-updated': 'changed a meeting point',
  'packing-created': 'added to the packing list',
  'ride-created': 'offered a ride',
  'photo-album-updated': 'updated the shared photo album',
  'poll-created': 'created a poll',
  'poll-voted': 'voted on a poll',
  'expense-added': 'added an expense',
  'expense-deleted': 'removed an expense',
  'expense-settled': 'settled up',
  expense_settled: 'settled up',
  'expense-edited': 'edited an expense',
  'payment-confirmed': 'confirmed a payment',
  'payment-disputed': 'said a payment has not arrived',
  'currency-changed': 'changed the crew currency',
  'settlement-undone': 'undid a payment',
  'home-base-updated': 'updated Home Base',
  'meeting-point-added': 'dropped a meeting point',
  'meeting-point-removed': 'removed a meeting point',
  'crew-updated': 'updated the crew',
  sos_raised: 'sent an SOS',
  sos_cleared: 'cleared an SOS',
  'checkin-started': 'started a check-in timer',
  'checkin-done': 'checked in safe',
  'battery-low': 'is low on battery',
};

/** The message the server (lib/checkin.ts) gives the SOS of a missed check-in timer. Only this text tells it from a pressed SOS. */
export const MISSED_CHECKIN_MESSAGE = 'Missed a check-in timer.';

// ── Crew money and packing ─────────────────────────────────────────────────

/**
 * Currencies a crew can be set to. USD only for now (FND-082); a crew that
 * already stores another code keeps it and still displays correctly. The server
 * reads this list too (lib/schemas/expenses.ts).
 */
export const CREW_CURRENCIES = ['USD'] as const;

/** Starter packing lists offered on an empty crew packing tab. */
export const PACKING_TEMPLATES: readonly { id: 'camping' | 'day-trip'; label: string; items: readonly string[] }[] = [
  {
    id: 'camping',
    label: 'Camping list',
    items: [
      'Tent',
      'Sleeping bags',
      'Camping chairs',
      'Cooler',
      'Headlamps',
      'Sunscreen',
      'Water jugs',
      'Portable charger',
      'Earplugs',
      'Rain ponchos',
      'First aid kit',
      'Trash bags',
    ],
  },
  {
    id: 'day-trip',
    label: 'Day trip list',
    items: [
      'Tickets',
      'Portable charger',
      'Sunscreen',
      'Refillable water bottle',
      'Earplugs',
      'Small bag',
      'Rain poncho',
      'Cash and card',
    ],
  },
];

// ── Expense categories ─────────────────────────────────────────────────────

/** Neutral icon keys for expense categories; each platform maps them to its own icon set. */
export type ExpenseIconKey = 'utensils' | 'beer' | 'car' | 'bed' | 'ticket' | 'wallet';

/**
 * Ordered expense category catalog. Each entry carries an `id` (server enum
 * value), an `icon` key (rendered per platform, never as emoji), and `label`.
 * The last entry (`other`) is the default/fallback.
 *
 * Single source for web ExpensesTab + mobile CrewExpenses.
 */
export const EXPENSE_CATEGORIES: readonly {
  id: string;
  icon: ExpenseIconKey;
  label: string;
}[] = [
  { id: 'food', icon: 'utensils', label: 'Food' },
  { id: 'drinks', icon: 'beer', label: 'Drinks' },
  { id: 'transport', icon: 'car', label: 'Ride' },
  { id: 'hotel', icon: 'bed', label: 'Hotel' },
  { id: 'tickets', icon: 'ticket', label: 'Tickets' },
  { id: 'other', icon: 'wallet', label: 'Other' },
] as const;

/**
 * Look up a category by id, falling back to the last entry (`other`).
 * Shared helper so both platforms use the same fallback logic.
 */
export function expenseCategoryFor(id: string): (typeof EXPENSE_CATEGORIES)[number] {
  return EXPENSE_CATEGORIES.find((c) => c.id === id) ?? EXPENSE_CATEGORIES[EXPENSE_CATEGORIES.length - 1]!;
}

// ── 5-tier rating scale ────────────────────────────────────────────────────

/**
 * 5-tier set-rating scale data. Icon refs are intentionally absent —
 * web uses Lucide (Flame, Smile, ThumbsUp, Meh, ThumbsDown) and mobile uses
 * Ionicons (flame, happy, thumbs-up, remove, thumbs-down); keep those per-
 * platform. `order` is lowest-first so the row reads as a level meter that fills left to right.
 *
 * Single source for web ratingIcon + mobile RatingButtons.
 */
export const RATING_SCALE_DATA: readonly {
  value: number;
  label: string;
  /** Display order, 0-indexed lowest-first (value 1 is order 0). */
  order: number;
}[] = [
  { value: 1, label: 'Nope', order: 0 },
  { value: 2, label: 'Meh', order: 1 },
  { value: 3, label: 'Okay', order: 2 },
  { value: 4, label: 'Good', order: 3 },
  { value: 5, label: 'Fire', order: 4 },
] as const;

/** Low to high numeric rating values, for rendering order. */
export const RATING_SCALE = RATING_SCALE_DATA.map((r) => r.value) as readonly number[];

/** Quick label lookup by numeric rating value. */
export const RATING_LABEL: Record<number, string> = Object.fromEntries(
  RATING_SCALE_DATA.map((r) => [r.value, r.label]),
);

/** Caption under the rating row; identical on web and mobile. */
export function ratingCaption(value: number | null): string {
  if (value == null || !RATING_LABEL[value]) return 'Tap to rate this set';
  return `You rated this: ${RATING_LABEL[value]} (${value} of 5)`;
}

export const PRIORITY_LABELS: Record<Priority, string> = {
  must: PRIORITY_SYMBOLS.must.label,
  'want-to-see': PRIORITY_SYMBOLS['want-to-see'].label,
  maybe: PRIORITY_SYMBOLS.maybe.label,
};

export const TRUSTED_MUTATION_HEADER = 'X-Festie-Request';

/**
 * Live Location tuning shared by web + mobile publishers. OFF by default; these
 * only apply once a user opts in per-session. Conservative on purpose: festival
 * phones have poor signal + limited battery.
 *   UPDATE_INTERVAL_MS — min time between published fixes (~10s).
 *   MIN_MOVE_METERS    — publish early if moved more than this since last send.
 *   FRESH_MS           — a peer newer than this reads as "live" (pulsing avatar);
 *                        between FRESH_MS and STALE_MS the marker desaturates and
 *                        shows a "last seen N ago" chip before it's swept.
 *   STALE_MS           — a peer older than this is swept from the map (matches
 *                        the server's 120s TTL; client sweep is defense in depth).
 */
export const LIVE_LOCATION = {
  UPDATE_INTERVAL_MS: 10_000,
  MIN_MOVE_METERS: 15,
  FRESH_MS: 30_000,
  STALE_MS: 120_000,
} as const;

/**
 * Time-boxed live-location sharing (the opt-in sheet on both apps). The user
 * picks an explicit bound up-front (default ~2h, Find My-style) after which the
 * publisher auto-expires — no silent indefinite sharing. There is no "until the
 * festival ends" preset: sharing is foreground-only on mobile, so it cannot
 * honestly promise that. "Rest of today" is built per call by liveShareOptions.
 * LIVE_SHARE_MAX_MS caps every share, including background shares. The server
 * re-exports it as MAX_SHARE_WINDOW_MS.
 */
export const LIVE_SHARE_MAX_MS = 12 * 3_600_000;

interface LiveShareDuration {
  id: string;
  label: string;
  /** Bound in ms (clamped to LIVE_SHARE_MAX_MS). */
  ms: number;
}

export const LIVE_SHARE_DURATIONS: readonly LiveShareDuration[] = [
  { id: '1h', label: '1 hour', ms: 3_600_000 },
  { id: '2h', label: '2 hours', ms: 7_200_000 },
  { id: '4h', label: '4 hours', ms: 14_400_000 },
];

export const LIVE_SHARE_DEFAULT_DURATION_ID = '2h';

/** Live-sharing copy single-sourced for web + mobile. The stop rule differs because the behaviour does. */
export const LIVE_SHARE_COPY = {
  title: 'Share my live location',
  weakGps: 'Weak GPS signal. Still sharing, and your location updates when it returns.',
  switchA11y: 'Share my live location with this crew',
  ruleNative: 'Only this crew sees it. It stops at the time you pick.',
  keepLocked: 'Keep sharing when my phone is locked',
  keepLockedHint: 'Uses more battery. Without this, sharing stops when you lock your phone or leave the app.',
  lockedOnSub: 'Keeps sharing while your phone is locked',
  lockedOffSub: 'Stops if you lock your phone or leave the app',
  bgDisclosureTitle: 'Share while your phone is locked?',
  bgDisclosureBody: (crewName: string, clock: string) =>
    `Festie will collect your location in the background, even when the app is closed or not in use, and send it only to ${crewName} until ${clock}. You can stop it any time in the Crew tab.`,
  bgDisclosureContinue: 'Continue',
  bgDeniedTitle: 'Allow location all the time',
  bgDeniedBodyIos: 'To keep sharing while your phone is locked, set Festie\'s location access to "Always" in Settings.',
  bgDeniedBodyAndroid: 'To keep sharing while your phone is locked, set Festie\'s location permission to "Allow all the time" in Settings.',
  bgDeniedShareOpen: 'Share while open',
  openSettings: 'Open Settings',
  fgsTitle: (crewName: string) => `Sharing your location with ${crewName}`,
  fgsBody: (clock: string) => `Until ${clock}. Open Festie to stop.`,
  stoppedNoticeTitle: 'Sharing stopped',
  ruleWeb: 'Only this crew sees it. It stops at the time you pick, or when you close this tab.',
  chooserTitle: 'Share your location for…',
  recommended: 'Recommended',
  restOfToday: (clock: string) => `Rest of today (until ${clock})`,
  battery: 'Show my battery level',
  batteryHint: 'Helps your crew see why your dot went quiet. At 10% or less, your crew feed says so once.',
  cancel: 'Not now',
  /** The one line while you share. `left` is a length of time: "40 min". */
  runningStrip: (left: string) => `Sharing your spot, ${left} left`,
  add15: 'Add 15 min',
  sharingTitle: "You're sharing your live location",
  sharingSub: (countdown: string, clock: string) => `Ends in ${countdown} · ${clock}`,
  pausedTitle: 'Sharing paused',
  pausedSub: (countdown: string, clock: string) => `Your crew can't see you. Ends in ${countdown} · ${clock}`,
  pause: 'Pause',
  pauseA11y: 'Pause sharing. Your crew stops seeing you.',
  resume: 'Resume',
  resumeA11y: 'Resume sharing my live location',
  stop: 'Stop',
  stopA11y: 'Stop sharing my live location',
  // One-time explainer before the first share on a device.
  explainerTitle: 'Before you share your location',
  explainerPoints: [
    'Only this crew sees where you are.',
    'Festie keeps no location history. It holds only your latest position, for 2 minutes at most.',
    'If you allow background location, it keeps going while your phone is locked. On the web it runs only while Festie is open.',
    'It stops at the time you pick. You can pause or stop it at any time.',
  ],
  explainerOk: 'Choose how long',
} as const;

export const LOW_POWER_COPY = {
  name: 'Save battery',
  hint: 'Pauses live location and background updates. Reminders still work.',
  livePaused: 'Live location is off while Save battery is on.',
  turnOff: 'Turn off Save battery',
  chip: 'Saving battery',
  chipSpoken: 'Save battery is on',
} as const;

/** The T10 crew-status sentence, shared by both apps. */
export const CREW_STATUS_HONESTY = 'Not live: each status shows when that crewmate last had signal.';

/** After a "Lost" status went out or was queued without a fresh fix. An older saved position can still show, so "current". */
export const LOST_NO_LOCATION = "We couldn't add your current location. Tell your crew where you are.";

export const CHECKIN_DURATIONS = [
  { minutes: 15, label: '15 min' },
  { minutes: 30, label: '30 min' },
  { minutes: 60, label: '1 hour' },
  { minutes: 120, label: '2 hours' },
] as const;

// The chip says "2 hours", but the sentence needs "a 2 hour timer".
const startTimerLabel = (duration: string) => `Start a ${duration.replace(/s$/, '')} timer`;

export const CHECKIN_COPY = {
  title: 'Check-in timer',
  idleBody:
    "Walking somewhere alone? Start a timer. If you don't check in on time, your crew gets an SOS with your last location.",
  startHeading: 'Start a timer',
  starting: 'Starting…',
  startA11y: startTimerLabel,
  confirmTitle: (duration: string) => `${startTimerLabel(duration)}?`,
  confirmBody: "If you don't check in on time, your crew gets an SOS with your last location.",
  confirmStart: 'Start',
  confirmCancel: 'Cancel',
  activeTitle: (clock: string) => `Check in by ${clock}`,
  activeBody: (countdown: string) => `${countdown} left. Tap I'm OK when you get there, or your crew gets an SOS.`,
  ok: "I'm OK",
  okA11y: "I'm OK. Stop the check-in timer.",
  started: (clock: string) => `Check-in timer set for ${clock}.`,
  noLocation: "We couldn't save your location. Tell your crew where you're going.",
  done: 'Checked in. Timer stopped.',
  ended: "Your timer had already ended, so your crew got an SOS. Clear it if you're OK.",
} as const;

export const BEACON_COPY = {
  button: 'Beacon',
  buttonHint: 'Flashes your screen so friends can spot you. Works without signal.',
  prompt: 'Hold your phone up high',
  footer: 'Turn your screen brightness all the way up.',
  done: 'Done',
  a11y: 'Beacon is on. Your screen is flashing so friends can spot you. Tap Done to stop.',
} as const;

/** Who an SOS reaches, as the confirm names it (useSosCrew). */
export interface SosCrew {
  name?: string;
  festivalName?: string | null;
}

/**
 * The one SOS control, on web and mobile. A pointer press must last `holdMs` before the confirm
 * opens. Keyboard and screen-reader activation skip the hold and open the same confirm at once.
 */
export const SOS_CONTROL = {
  holdMs: 1000,
  name: 'Send SOS',
  hint: 'Opens a confirmation first. Press and hold for one second, or activate it with a screen reader or keyboard.',
  tapHint: 'Hold to send SOS',
  /** `festivalName` only when the crew belongs to another festival than the selected one. */
  confirmTitle: ({ name = 'your crew', festivalName }: SosCrew = {}) =>
    `Send an SOS to ${name}${festivalName ? ` (${festivalName})` : ''}?`,
  confirmSend: ({ name }: SosCrew = {}) => (name ? `Send SOS to ${name}` : 'Send SOS'),
  confirmBody:
    'Everyone in this crew gets an alert with your last location so they can find you. Use this for emergencies. It alerts your crew only. It does not contact 911 or festival staff.',
  locationAddedToast: 'Location added to your SOS',
  alreadyActiveToast: 'You just sent an SOS. Wait a moment before sending another.',
} as const;

/** Words for an active SOS, on web and mobile. */
export const ACTIVE_SOS_COPY = {
  ownAction: 'Open',
  ownHint: 'Open your SOS to clear it',
  // "yet": the position often follows a few seconds after the raise.
  noLocation: 'No location yet. Call or message them.',
} as const;

/** T52 find-your-friends copy: the compass "Point to" row, "Looking for you", near-stage and the battery line. */
export const FIND_FRIEND_COPY = {
  pointTo: 'Point to',
  pointToA11y: (label: string) => `Point the compass at ${label}`,
  peerNote: (name: string) => `Straight-line direction to where ${name} last shared. It moves when they do.`,
  explicitNote: 'Straight-line direction. Works without signal.',
  sosNote: (name: string) => `Where ${name} raised the SOS. Works without signal.`,
  peerAge: (age: string) => `Location ${age}`, // age from formatStaleness: "as of 2m ago"
  peerGoneTitle: (name: string) => `${name} isn't sharing their location now`,
  peerGoneBody: 'The compass needs them to share. You can still tell them you are looking.',
  emptyTitle: 'Nothing to point at yet',
  emptyBody: 'Save a meeting point with a map pin, or ask a crewmate to share their live location.',
  openCompassButton: 'Open the compass',
  nudge: 'Looking for you',
  nudgeA11y: (name: string) => `Tell ${name} you are looking for them`,
  nudgeHint: (name: string) => `Sends ${name} a push. It never shares where you are.`,
  nudgeSent: (name: string) => `Sent. ${name} gets a push if their crew notifications are on.`,
  nudgeLimited: (name: string) => `You told ${name} in the last 5 minutes. Try again later.`,
  nudgeGone: (name: string) => `${name} is no longer in this crew.`,
  nudgeUnavailable: '"Looking for you" is not available right now.',
  nudgeOffline: 'No signal. Nothing was sent.',
  nudgeFailed: "Couldn't send it. Try again.",
  openCompass: 'Compass',
  openCompassA11y: (name: string) => `Open the compass pointing at ${name}`,
  nearStage: (stage: string) => `near ${stage}`,
  batteryVerb: (pct: number) => `has ${pct}% battery left`,
  batteryDetail: (clock: string) => `last location update ${clock}`,
  walkEta: (eta: string) => `~${eta} walk`,
  distanceA11y: (distance: string, label: string) => `${distance} to ${label}, straight-line distance`,
} as const;

/** Intro slides, single-sourced for web and mobile (design-system-23). Slide 1 names the three priorities. */
export const ONBOARDING_SLIDES_SHARED = [
  {
    key: 'plan',
    title: 'Plan your weekend',
    description: 'Tap Must See, Want to See or Maybe on any set. Your plan fills in across every stage.',
  },
  {
    key: 'crew',
    title: 'Keep your crew together',
    description: 'Compare plans, set meeting points and find each other when the signal drops.',
  },
  {
    key: 'reminders',
    title: 'Reminders before your sets',
    description: 'Get a reminder before each set you picked.',
  },
] as const;

/** The scripted mini lineup on the plan slide and the guest picks teaser, shared by web and mobile (DP-56). */
export const INTRO_LINEUP_COPY = {
  day: 'Friday',
  hint: 'Tap a set to change its priority.',
  unpicked: 'Not picked',
  picks: (n: number): string => `${n} ${n === 1 ? 'pick' : 'picks'}`,
  clash: (a: string, b: string): string => `Clash: ${a} and ${b} overlap`,
} as const;

export const ONBOARDING_COPY = {
  dialogLabel: 'Welcome to Festie',
  next: 'Next',
  skip: 'Skip',
  skipA11y: 'Skip intro',
  step: (n: number, of: number) => `Step ${n} of ${of}`,
  festival: {
    title: 'Which festival?',
    description: 'Pick the one you are going to. You can switch later.',
  },
  going: {
    title: 'Going with friends?',
    description: 'A crew shares plans, meeting points and where everyone is.',
    start: 'Start a crew',
    join: 'I have an invite code',
    solo: 'Just me',
  },
  signInPrompt: 'Already have an account?',
  signIn: 'Sign in',
} as const;

/** Rate and What you caught: a festival id the server does not know, and a festival that has not started. */
export const WRAP_STATE_COPY = {
  notFound: { title: 'Festival not found', description: 'This link points to a festival that no longer exists.' },
  notStarted: {
    title: "The festival hasn't started",
    description: 'Come back once the festival starts to rate sets and mark what you caught.',
  },
} as const;

export const INTRO_REPLAY_COPY = {
  title: 'How Festie works',
  hint: 'Replay the intro',
  a11y: 'Replay the Festie intro',
  button: 'Replay',
} as const;

export const FESTIVAL_READY_COPY = {
  title: 'Festival ready',
  hide: 'Hide',
  hideA11y: 'Hide the Festival ready checklist',
  items: {
    picks: { label: 'Pick your first sets', hint: 'Tap Must See, Want to See or Maybe on any set below.' },
    crew: { label: 'Start or join a crew', hint: 'Share plans and find each other on the day.' },
    reminders: { label: 'Turn on set reminders', hint: 'Get a reminder before each set you picked.' },
    offline: { label: 'Download for offline', hint: 'Keep your schedule and picks when the signal drops.' },
  },
  /** The picks item when the festival has an announced lineup: a mark counts too. */
  markOrPickLabel: 'Pick your first acts',
  markOrPickHint: 'Tap Pick on any act below.',
} as const;

/** The link that leaves the app for an artist's Spotify page; web adds "opens in new tab" to the name. */
export const SPOTIFY_LINK_COPY = {
  open: 'Open in Spotify',
  a11y: (artist: string): string => `Open ${artist} in Spotify`,
} as const;

/** Guest sign-in prompts, single-sourced so web and mobile teasers match. */
export const GUEST_PROMPT_COPY = {
  createAccount: 'Create account',
  signIn: 'Sign in',
  setSheet: 'Create a free account to keep private notes, set reminders and compare crew overlap.',
  /** Signed in but not yet in this festival: no profile to hold notes or reminders. */
  joinForNotes: 'Join this festival to unlock notes and reminders.',
  /** The same two once the festival is over: no set offers a reminder any more. */
  setSheetOver: 'Create a free account to keep private notes and compare crew overlap.',
  joinForNotesOver: 'Join this festival to unlock notes.',
  follow: {
    title: (festivalName: string): string => `Follow ${festivalName}`,
    message: 'Create a free account to hear when the lineup and set times are out.',
  },
  guestPicks: {
    title: (count: number): string =>
      count === 0
        ? 'Your picks are saved on this device'
        : `Your ${count} ${count === 1 ? 'pick is' : 'picks are'} saved on this device only`,
    body: 'Create a free account to keep them on every device and plan with your crew.',
    bodyOver: 'Create a free account to keep them on every device.',
    cta: 'Create free account',
    signIn: 'I have an account',
  },
  teasers: {
    picks: {
      title: 'Save your festival picks',
      message: 'Create a free account to mark sets Must See, Want to See or Maybe, and share them with your crew.',
    },
    crew: {
      title: 'Plan with your crew',
      message: 'Create a free account to invite friends, compare picks and find the sets you all want to see.',
    },
    wrap: {
      title: 'See your Festival Wrap',
      message: 'Create a free account to rate sets and get a Festival Wrap to share.',
    },
  },
} as const;

export const SOCKET_RECONNECTION_CONFIG = {
  reconnection: true,
  reconnectionDelay: 1000,
  randomizationFactor: 0.5,
  reconnectionDelayMax: 5000,
  reconnectionAttempts: Infinity,
};

// Artists in one B2B set. The server enforces this value: lib/constants.ts re-exports it.
export const MAX_ARTISTS_PER_SET = 8;

// ── Crew limits ────────────────────────────────────────────────────────────
// The server enforces these values: `lib/constants.ts` re-exports them.
export const MAX_CREWS_PER_FESTIVAL = 3;
export const MAX_OPEN_POLLS_PER_CREW = 3;
export const DEFAULT_CREW_MAX_MEMBERS = 30;
