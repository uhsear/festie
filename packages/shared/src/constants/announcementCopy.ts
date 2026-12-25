import type { AnnouncementScreen, AnnouncementSeverity, AnnouncementStatus } from '../types/announcement';

const people = (n: number) => (n === 1 ? '1 person' : `${n} people`);

export const ANNOUNCEMENT_COPY = {
  heading: 'Announcements',
  intro: (festivalName: string) =>
    `Send a short notice to everyone who joined ${festivalName}. It arrives as a push and shows as a banner in the app for 24 hours. People see it as from Festie, not from the organizer.`,
  audience: (n: number) => `${people(n)} joined this festival.`,
  fields: {
    title: 'Title',
    message: 'Message',
    importance: 'Importance',
    opens: 'Opens',
    when: 'When',
    counter: (used: number, max: number) => `${used}/${max}`,
    sendAtLabel: (zone: string) => `Send at (your time, ${zone})`,
  },
  severityLabels: { info: 'Info', urgent: 'Urgent' } satisfies Record<AnnouncementSeverity, string>,
  screenLabels: {
    home: 'Festival home',
    map: 'Map',
    timeline: 'Timeline',
    picks: 'My picks',
    'festival-mode': 'Now & Next',
    crew: 'Crew',
  } satisfies Record<AnnouncementScreen, string>,
  whenNow: 'Now',
  whenLater: 'At a set time',
  // The audience line above the form and the question after the press say how many people it reaches.
  submitNow: (_people: number) => 'Post now',
  submitLater: 'Schedule',
  confirmSend: {
    title: 'Send this announcement?',
    text: (n: number) =>
      `${people(n)} get a push now. People who turned off schedule alerts get no push. People in quiet hours, or who already had 6 alerts this hour, find it in their inbox instead. You can't unsend a push.`,
    cancel: 'Cancel',
    confirm: 'Send',
  },
  confirmTakeDown: {
    title: 'Take down this banner?',
    text: "The banner goes away for everyone. The push already sent stays on people's phones.",
    cancel: 'Keep',
    confirm: 'Take down',
  },
  queued: (n: number | null) => (n === null ? 'Announcement queued.' : `Announcement queued for ${people(n)}.`),
  scheduled: (when: string) => `Announcement scheduled for ${when}.`,
  cancelledToast: 'Announcement cancelled',
  takenDownToast: 'Banner taken down',
  listEmpty: 'No announcements yet.',
  noAccess: { title: 'No access', text: "You can't post announcements for this festival." },
  urgentTag: 'Urgent',
  statusLine: (status: AnnouncementStatus, when: string, n: number | null): string => {
    switch (status) {
      case 'scheduled':
        return `Scheduled for ${when}`;
      case 'sent':
        return `Sent ${when} to ${people(n ?? 0)}`;
      case 'cancelled':
        return 'Cancelled';
      case 'expired':
        return 'Not sent: more than 30 minutes late';
    }
  },
  // An organization's owner: a banner for everyone who joined, a push only once Festie verifies the organization.
  organizer: {
    intro: (festivalName: string) =>
      `Post a short notice for everyone who joined ${festivalName}. It shows as a banner in the app for 24 hours. People see it as from Festie, not from your team.`,
    audience: (n: number | null) =>
      n === null ? 'Fewer than 20 people have joined this festival yet.' : `${people(n)} joined this festival.`,
    submitNow: 'Post now',
    noPush: 'This shows as a banner only. Festie sends a push for it after it verifies your organization.',
    confirmText: (push: boolean) =>
      push
        ? "This sends a push and shows a banner. People who turned off schedule alerts get no push. You can't unsend a push."
        : 'This shows as a banner in the app for 24 hours. No push goes out until Festie verifies your organization.',
    sentLine: (when: string) => `Sent ${when}`,
  },
  rowCancel: 'Cancel',
  rowTakeDown: 'Take down banner',
  banner: {
    kicker: (severity: AnnouncementSeverity) => (severity === 'urgent' ? 'Urgent · From Festie' : 'From Festie'),
    open: 'Open',
    dismiss: 'Dismiss announcement',
    readMore: 'Read more',
    readLess: 'Show less',
    label: (kicker: string, title: string, body: string) => `${kicker}: ${title}. ${body}`,
  },
} as const;
