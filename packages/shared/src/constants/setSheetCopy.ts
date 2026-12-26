import { RETRY_LABEL } from './retryCopy';

/** Set detail sheet copy shared by web and mobile: deep-link failures, archived note, reminder chips. */
export const SET_SHEET_COPY = {
  /** One muted line at the top of the actions block when the festival is archived. */
  readOnlyNote: 'This festival has ended. Picks and notes are read-only.',
  /** Where an empty share view would otherwise ask for picks that can no longer be made. */
  picksClosed: 'This festival has ended, so picks are closed.',
  /** Loading label while a deep-linked set resolves; the set name is not known yet. */
  opening: 'Opening set…',
  /** One-tap join for a signed-in user who is not in this festival yet. */
  join: {
    cta: 'Join this festival',
    busy: 'Joining…',
    failure: "Couldn't join this festival. Try again.",
  },
  setLink: {
    offline: {
      title: "You're offline",
      message: "This set link needs a connection to open. Try again once you're back online.",
    },
    error: {
      title: "Couldn't open this set",
      message: 'Something went wrong on our end. Try again in a moment.',
    },
    gone: {
      title: 'Set not found',
      message: 'That set is no longer available.',
    },
    retry: 'Try again',
    back: 'Back to schedule',
  },
  /** Save-failure lines and the retry action, the same words on both platforms. */
  status: {
    pickNotSaved: 'Pick not saved.',
    reminderNotSaved: 'Reminder not saved.',
    noteJoined: 'Saved. This note also changed on another device, so both texts are kept.',
    noteTooLong: 'Not saved. This note also changed on another device, and both texts together are too long. Make yours shorter.',
    retry: RETRY_LABEL,
  },
  reminder: {
    /** Visible chip text; the accessible name starts with it (WCAG 2.5.3). */
    chipLabel: (minutes: number) => (minutes === 60 ? '1 hr' : `${minutes} min`),
    chipA11y: (minutes: number) =>
      minutes === 60 ? 'Remind me 1 hour before' : `Remind me ${minutes} minutes before`,
    clearHint: 'Tap again to clear this reminder.',
    keepHint: 'Tap to keep it as your own reminder.',
  },
} as const;

/** The words of the new set sheet. A block of their own, so the start of the web app does not load them. Times and stages come in as text. */
export const SET_ANSWER_COPY = {
  until: (time: string) => `until ${time}`,
  howWasIt: 'How was it?',
  rate: 'Rate this set',
  noTime: 'Time not out yet',
  ended: (dayAndTime: string) => `Ended, ${dayAndTime}`,
  locked: 'This festival is over. You can look, not change.',
  remind: 'Remind me',
  keep: (name: string) => `Keep ${name}`,
  keepSpoken: (name: string, other: string) => `Keep ${name} and remove ${other}`,
  noSignal: 'Listening needs signal.',
  preview: 'Play a preview',
  spotify: 'Open on Spotify',
  alsoOn: (stage: string) => `Also on ${stage}`,
  sameTime: 'At the same time',
  seeAll: (n: number) => `See all ${n}`,
  report: 'Report a mistake',
  gone: {
    title: 'This set is not here',
    message: 'It was taken off the lineup, or the link is old.',
    button: 'Browse the lineup',
  },
} as const;
