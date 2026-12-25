/**
 * dayCopy.ts: the words of the lineup and the festival day: the lead, the clash, the split, the reminder. Web and phone
 * read them here. Import it by its own path (`@festie/shared/constants/dayCopy`); it is not in the barrel, so the start
 * of the web app never loads it.
 *
 * Minutes come in as numbers and leave as `formatSpan` writes them. Clock times and weekdays come in as text.
 */
import { formatSpan } from '../utils/formatSpan';

const sets = (n: number): string => (n === 1 ? 'set' : 'sets');

export const DAY_COPY = {
  lead: { next: 'Next for you', playing: 'Playing, your pick' },
  playingMine: 'Playing, your picks',
  playingGuest: 'Now on the lineup',
  nextGuest: 'Next on the lineup',
  more: (n: number) => `${n} more`,
  earlier: (n: number) => `Earlier, ${n} ${sets(n)}`,
  hideEarlier: (n: number) => `Hide ${n} earlier ${sets(n)}`,
  leaveNow: 'Leave now',
  /** One clash. `more` counts the other sets that clash too. A tight change has no overlap: use the badge's `base`. */
  clash: (min: number, name: string, more = 0) =>
    `${formatSpan(min)} clash with ${name}${more > 0 ? ` and ${more} more` : ''}`,
  clashDay: (n: number, day: string) => `${n} sets clash on ${day}`,
  clashUpTo: (min: number) => `Up to ${formatSpan(min)}`,
  clashSheet: 'Keep one, the others go. You can undo it.',
  best: 'You see the most of this one',
  alsoPlays: (name: string, day: string) => `${name} also plays on ${day}`,
  moveIt: 'Move it',
  split: 'Split the time',
  keepAll: 'Keep all',
  keepBoth: 'Keep both',
  reminder: (min: number) => (min > 0 ? `Reminder, ${formatSpan(min)} before` : 'Reminder, at start'),
  remindsAt: (time: string) => `Reminds you ${time}`,
  timesOut: "Times aren't out yet. We'll tell you.",
  startsIn: 'Starts in',
  over: (name: string) => `${name} is over`,
  wrap: "That's a wrap",
  dayLine: (n: number, time: string) => `${n} ${sets(n)}, first at ${time}`,
  noNotes: 'No notes yet. Open a set and add one.',
  noReminders: 'No reminders yet. Open a set and add one.',
  ownHigherStays: 'Your own higher picks stay.',
} as const;
