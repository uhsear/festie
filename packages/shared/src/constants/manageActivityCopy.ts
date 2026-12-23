import { RETRY_LABEL } from './retryCopy';

// The words of the organizer Activity and Organization profile screens on mobile (the /manage mirror).
// Web reads the day headings and the profile field errors.
export const MANAGE_ACTIVITY_COPY = {
  title: 'Activity',
  loading: 'Loading activity…',
  loadError: { title: "Couldn't load the activity", fallback: 'Check your connection, then try again.' },
  retry: RETRY_LABEL,
  empty: { title: 'No activity yet', message: 'Changes to your festivals and team show up here.' },
  noAccess: { title: 'No access', message: 'Only owners of the organization can see its activity.' },
  intro: (count: number, capped: boolean) =>
    `${count === 1 ? 'The latest change' : `The latest ${count} changes`} by your team and by Festie.${capped ? ' More changes may be listed below.' : ''}`,
  loadMore: 'Load more',
  loadingMore: 'Loading…',
  loadMoreFailed: "Couldn't load more changes. Try again.",
  today: 'Today',
  yesterday: 'Yesterday',
  earlier: 'Earlier',
} as const;

export const MANAGE_PROFILE_COPY = {
  title: 'Organization profile',
  loading: 'Loading the organization…',
  loadError: { title: "Couldn't load the organization", fallback: 'Check your connection, then try again.' },
  retry: RETRY_LABEL,
  name: 'Name',
  displayName: 'Display name',
  contactEmail: 'Contact email',
  website: 'Website',
  nameLockedHint: 'Verified organizations can only be renamed by Festie support.',
  displayNameHint: 'Teammates and emails use this instead of the name. Leave it empty to use the name.',
  contactEmailHint: 'Where Festie writes to you about your festivals.',
  save: 'Save organization',
  saving: 'Saving…',
  saved: 'Organization saved.',
  saveFailed: "Couldn't save the organization. Try again.",
  unsaved: 'Unsaved changes',
  changedElsewhere: 'Someone else changed this. Your edits are kept.',
  reloadTheirs: 'Reload their version',
  readOnlyHint: 'Only owners can edit the profile.',
  errors: {
    name: 'Enter a name with at least 2 characters.',
    displayName: 'Use at least 2 characters, or leave it empty.',
    contactEmail: 'Enter an email address like name@example.com.',
    website: 'Enter a full web address starting with https://.',
  },
} as const;
