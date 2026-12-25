// What the crew store needs on the first page load. crewManage.ts re-exports it and holds the rest, which loads with the crew screens.
import { MAX_OPEN_POLLS_PER_CREW } from '../constants/config';

const KEEPS_PICKS = 'Your picks and notes stay with you.';

/** Strings both apps show for crew management. */
export const crewCopy = {
  joined: (crew: string) => `You joined ${crew}`,
  removed: (name: string) => `Removed ${name}`,
  left: (crew: string) => `You left ${crew}`,
  deleted: (crew: string) => `Deleted ${crew}`,
  transferred: (name: string) => `${name} now owns the crew`,
  inviteRegenerated: 'New invite code ready',
  inviteCrewFull: (isOwner: boolean) =>
    isOwner ? 'Crew is full. Remove a member to invite.' : 'Crew is full. Ask the owner to make room.',
  renamed: 'Crew renamed',
  added: (username: string) => `Added ${username}`,
  noUserCalled: (q: string) => `No user called "${q}". Check the spelling.`,
  handOverTitle: (crew: string) => `Who should own ${crew}?`,
  keepsPicks: KEEPS_PICKS,
  handOverBody: `Pick a new owner. Then you leave the crew. ${KEEPS_PICKS}`,
  handOverConfirm: 'Hand over and leave',
  handedOverAndLeft: (crew: string, name: string) => `You left ${crew}. ${name} owns it now.`,
  handOverPartial: (crew: string, name: string) =>
    `${name} now owns ${crew}, but leaving failed. Tap Leave crew to try again.`,
  createFor: (label: string) => `For ${label}`,
  pickFestivalFirst: 'Pick a festival first. A crew belongs to one festival.',
  inviteCardTitle: 'Invite your crew',
  inviteCardBody: (crew: string) => `${crew} is just you so far. Share the link and friends join in one tap.`,
  addTotem: 'Add a crew totem',
  totemExplainer: 'A crew totem is the flag or sign you hold up so friends can spot you in the crowd.',
  endPoll: (isSchedule: boolean) =>
    isSchedule
      ? 'Voting stops and everyone sees the result. The winning set becomes a meeting point for the whole crew, and you get a reminder 15 min before.'
      : 'Voting stops and everyone sees the result.',
  pollCap: `Close a poll to start another. A crew can have ${MAX_OPEN_POLLS_PER_CREW} open polls.`,
  deleteOwnedTitle: 'Crews you own',
  deleteOwnedBody: 'Choose who takes over each crew. If you skip this, the member who joined first takes over.',
  newOwnerFor: (crew: string) => `New owner for ${crew}`,
  tabBadgeOpen: (n: number) => `, ${n} open`,
  tabBadgeAttention: ', needs attention',
  badInviteCode: "That code doesn't look right. Codes have 6 letters and numbers.",
  selectFailed: "Couldn't select crew. Try again.",
  activityEmptyTitle: 'No activity yet',
  activityEmptyBody: 'Crew events will appear here as they happen.',
  activityActor: 'Someone',
  deleteSolo: (n: number) =>
    n === 1
      ? "You're the only member of 1 crew. It is deleted with your account after 30 days."
      : `You're the only member of ${n} crews. They are deleted with your account after 30 days.`,
};

/** The server's reminder day: one settle-up reminder per person per UTC day. */
export const utcDay = (now: Date = new Date()): string => now.toISOString().slice(0, 10);
