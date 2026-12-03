import { api } from './api';
import { useCrewStore } from '../stores/crewStore';
import { useLiveLocationStore } from '../stores/liveLocationStore';
import { useModerationStore } from '../stores/moderationStore';
import type { ReportCreated, ReportSetBody, ReportUserBody } from '../types/moderation';

// Report and block are online only. They match no offline-queue pattern in api.ts, so a failed
// request throws instead of queueing.

type ReportUserInput = ReportUserBody;

export const reportUser = (input: ReportUserInput) =>
  api.post<ReportCreated>('/moderation/reports', {
    reportedUserId: input.reportedUserId,
    crewId: input.crewId,
    reason: input.reason,
    details: (input.details ?? '').trim(),
  });

export const reportSet = (input: ReportSetBody) =>
  api.post<ReportCreated>('/moderation/set-reports', {
    festivalId: input.festivalId,
    setId: input.setId,
    reason: input.reason,
    details: (input.details ?? '').trim(),
  });

/** Re-read the lists the server now filters (or stops filtering) for this viewer. */
function reloadCrewLists(crewId: string): void {
  const crew = useCrewStore.getState();
  for (const load of [crew.loadStatuses, crew.loadActivity, crew.loadPolls, crew.loadRides, crew.loadPacking]) {
    load(crewId).catch((err) => console.warn('[moderation] crew list reload failed', err));
  }
}

export async function blockUser(userId: string, crewId: string): Promise<void> {
  await useModerationStore.getState().block(userId);
  useLiveLocationStore.getState().removePeer(userId);
  reloadCrewLists(crewId);
}

export async function unblockUser(userId: string, crewId: string): Promise<void> {
  await useModerationStore.getState().unblock(userId);
  reloadCrewLists(crewId);
}
