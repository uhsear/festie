import { joinNames } from '../utils/polls';

/**
 * The words of what leads a crew page (utils/crewLead.ts decides which one leads). Web and mobile read them here.
 * Import it by its own path: it is not in the index, so the first page load of the web app does not hold it.
 * Words that have another home stay there: GUIDE_BUTTON, CHECKIN_COPY, COPY.meetingPoint and COPY.wrap.
 */
export const CREW_LEAD_COPY = {
  /** Spoken name of the three dots beside a name. */
  menu: (name: string) => `More for ${name}`,
  meet: {
    tag: 'Next meeting point',
    coming: "I'll be there",
    daily: (clock: string) => `Every day, ${clock}`,
    noPin: 'Not on the map yet',
    addPin: 'Pin it on the map',
  },
  emergency: { anyTime: 'Any time', setTime: 'Set a time to meet' },
  none: { title: 'Where do you meet?', fact: 'Drop a pin so your crew knows where to meet.' },
  timer: { fact: "Tap I'm OK when you get there, or your crew gets an SOS" },
  over: {
    title: (festival: string) => `${festival} is over`,
    fact: 'Your crew, your plan and your money stay here.',
  },
  solo: { fact: 'Share the link and friends join in one tap.' },
  members: { room: (spots: number) => `Room for ${spots} more`, full: 'Your crew is full', locked: 'The crew is locked' },
  set: { tag: 'Up next for your crew' },
  ask: { title: 'What does your crew think?', button: 'Ask your crew' },
  money: {
    owe: (name?: string) => (name ? `You owe ${name}` : 'You owe'),
    owed: 'You are owed',
    even: 'All settled up',
    waiting: 'You said you paid. They still have to confirm it.',
    noPayName: 'They have not added a payment name. Pay them directly, then tell Festie.',
    spent: (crew: string, amount: string) => `${crew} has spent ${amount} so far.`,
  },
} as const;

/** Who comes to a meeting point: "You, jordan and casey will be there". `names` holds the others. Null when nobody said so. */
export function comingLine(names: readonly string[], mine: boolean): string | null {
  const all = mine ? ['You', ...names] : [...names];
  if (all.length === 0) return null;
  // Three at most, as many as FaceStack has discs. The rest is a count.
  const shown = all.length > 3 ? [...all.slice(0, 2), `${all.length - 2} others`] : all;
  return `${joinNames(shown)} will be there`;
}
