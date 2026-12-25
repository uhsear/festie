import type { OrgRole } from '../services/organizer';

// The words and pure rules of the organizer team screen, shared by web ManageTeam and mobile app/manage/team.

// An owner adds and changes editors and viewers only. Owners are Festie's to set (plan-v3 3.3).
export const TEAM_ROLES: ReadonlyArray<{ value: OrgRole; label: string }> = [
  { value: 'editor', label: 'Editor' },
  { value: 'viewer', label: 'Viewer' },
];

export const TEAM_ROLE_LABEL: Record<OrgRole, string> = { owner: 'Owner', editor: 'Editor', viewer: 'Viewer' };

export const TEAM_ROLE_TEXT: Record<OrgRole, string> = {
  owner: 'Owner. Can do everything, including the team.',
  editor: 'Editor. Can change festivals.',
  viewer: 'Viewer. Can look but not change.',
};

export const TEAM_EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;

/** An owner's own row never offers Remove or a role change: owners are Festie's to set. */
export const canChangeTeamMember = (canManage: boolean, memberRole: OrgRole) => canManage && memberRole !== 'owner';

/** The server's stand-in labels start a phrase, so after "by" their article is lower case. Names keep their case. */
export const nameAfterBy = (label: string): string =>
  /^A (former teammate$|teammate($| at ))/.test(label) ? `a${label.slice(1)}` : label;

export const MANAGE_TEAM_COPY = {
  title: 'Team',
  loading: 'Loading team…',
  loadError: { title: "Couldn't load your team", fallback: 'Check your connection, then try again.' },
  youAre: (role: OrgRole | 'admin') =>
    role === 'owner' ? 'You are an owner.' : role === 'admin' ? 'You are a Festie admin.' : `You are ${role === 'editor' ? 'an editor' : 'a viewer'}.`,
  ownersOnly: (orgName: string, owners: string[]) =>
    `Only an owner of ${orgName} can change the team${owners.length > 0 ? `: ${owners.join(', ')}` : ''}.`,
  suspended: "Your organization's access is paused. Your published festivals stay visible to attendees.",
  contactFestie: 'Contact Festie',
  members: (count: number) => `Members (${count})`,
  teammate: 'A teammate',
  you: 'You',
  noDisplayName: 'Add a display name so your team can tell who you are.',
  addDisplayName: 'Add it in Account',
  addedBy: (name: string, active: boolean) => `Added by ${nameAfterBy(name)}.${active ? '' : ' Not active yet.'}`,
  roleOf: (label: string) => `Role of ${label}`,
  roleChanged: 'Role changed.',
  roleChangeFailed: "Couldn't change the role. Try again.",
  roleNotChanged: (roleLabel: string) => `Role not changed. It is still ${roleLabel}.`,
  remove: 'Remove',
  removeA11y: (label: string) => `Remove ${label}`,
  removeTitle: (label: string) => `Remove ${label}?`,
  removeMemberBody: (orgName: string) => `They lose access to ${orgName} at once. You can add them again later.`,
  removedMember: (label: string) => `Removed ${label}.`,
  waiting: (count: number) => `Waiting to join (${count})`,
  invitationRole: (role: OrgRole) => (role === 'viewer' ? 'Viewer' : role === 'editor' ? 'Editor' : 'Owner'),
  invitationAddedBy: (name: string) => `Added by ${nameAfterBy(name)}.`,
  invitationExpired: 'Expired: they can no longer join with this invitation. Add them again to send a new one.',
  invitationLive: 'Joins when they sign in with this email and confirm it.',
  removeInvitationA11y: (email: string) => `Remove ${email} from the waiting list`,
  removeInvitationBody: 'They will not join unless you add them again.',
  removedInvitation: (email: string) => `Removed ${email} from the waiting list.`,
  addForm: 'Add a member',
  emailLabel: 'Email',
  emailPlaceholder: 'name@venue.example',
  emailInvalid: 'Enter an email address like name@example.com.',
  roleLabel: 'Role',
  addMember: 'Add member',
  added: 'Added. They get one email, and join when they sign in with this address and confirm it.',
  addedNoEmail: 'Added, but the email could not be sent. Tell them to sign in with this address.',
  addFailed: "Couldn't add them. Try again.",
  actionFailed: "Couldn't finish that. Try again.",
  pendingApproval: 'Adding people unlocks when Festie approves your organization.',
} as const;
