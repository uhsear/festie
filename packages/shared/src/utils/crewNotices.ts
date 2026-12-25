// Loads with the first page of the web app, so the text of the activity feed stays in crewActivity.

export function crewNoticeText(kind: 'removed' | 'deleted', crewName: string | null): { title: string; message: string } {
  if (kind === 'removed') {
    return { title: 'Removed from crew', message: crewName ? `You were removed from ${crewName}.` : 'You were removed from a crew.' };
  }
  return { title: 'Crew deleted', message: crewName ? `${crewName} was deleted by its owner.` : 'Your crew was deleted by its owner.' };
}

/** For the raiser, when a crewmate ended their SOS. */
export function sosResolvedNoticeText(clearedBy: string): string {
  return `${clearedBy} marked your SOS resolved. If you still need help, send it again.`;
}

/** For the raiser, when their SOS ended while they were away. The cause is not known: a crewmate, another device or the one-hour limit. */
export const SOS_ENDED_NOTICE = {
  title: 'Your SOS has ended',
  message: 'Your SOS is no longer showing to your crew. If you still need help, send it again.',
};

export function festivalNoticeText(kind: 'deleted' | 'access-revoked', festivalName: string | null): { title: string; message: string } {
  if (kind === 'access-revoked') return { title: 'Access removed', message: 'You no longer have access to this festival.' };
  return { title: 'Festival deleted', message: festivalName ? `${festivalName} was deleted.` : 'This festival was deleted.' };
}
