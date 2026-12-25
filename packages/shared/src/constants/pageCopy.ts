// Text and lists that only single pages and sheets show. They live apart from config.ts, which the first page load of the
// web app holds, and load with the page that uses them. config.ts re-exports them.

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

// ── Crew packing ───────────────────────────────────────────────────────────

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

// ── Crew status, check-in timer and beacon ─────────────────────────────────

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

/** T52 find-your-friends copy: the compass "Point to" row, "Looking for you", near-stage and the battery line. */
export const FIND_FRIEND_COPY = {
  pointTo: 'Point to',
  pointToA11y: (label: string) => `Point the compass at ${label}`,
  peerNote: (name: string) => `Straight-line direction to where ${name} last shared. It moves when they do.`,
  explicitNote: 'Straight-line direction. Works without signal.',
  sosNote: (name: string) => `Where ${name} sent the SOS. Works without signal.`,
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

// ── Intro and first steps ──────────────────────────────────────────────────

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
