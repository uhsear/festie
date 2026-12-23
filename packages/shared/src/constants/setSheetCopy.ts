import { RETRY_LABEL } from './retryCopy';

/** Set detail sheet copy shared by web and mobile: deep-link failures, archived note, reminder chips, crew notes. */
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
  /** Section heading for other members' notes; the editable block is "Crew note". */
  crewNotes: 'Crew notes',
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
      message: 'That set link is no longer available.',
    },
    retry: 'Try again',
    back: 'Back to schedule',
  },
  /** Save-failure lines and the retry action, the same words on both platforms. */
  status: {
    pickNotSaved: 'Pick not saved.',
    reminderNotSaved: 'Reminder not saved.',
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
