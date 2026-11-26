import { api } from './api';
import { useLiveLocationStore } from '../stores/liveLocationStore';
import { useModerationStore } from '../stores/moderationStore';
import type { ReportReason } from '../types/moderation';

// Report and block are online only. They match no offline-queue pattern in api.ts, so a failed
// request throws instead of queueing.

export interface ReportUserInput {
  reportedUserId: string;
  crewId: string;
  reason: ReportReason;
  details?: string;
}

export const reportUser = (input: ReportUserInput) =>
  api.post<{ id: string }>('/moderation/reports', {
    reportedUserId: input.reportedUserId,
    crewId: input.crewId,
    reason: input.reason,
    details: (input.details ?? '').trim(),
  });

/** Re-read the lists the server now filters (or stops filtering) for this viewer. */
// crewStore loads lazily: importing it here would pull festivalDataStore into every services barrel consumer.
async function reloadCrewLists(crewId: string): Promise<void> {
  const { useCrewStore } = await import('../stores/crewStore');
  const crew = useCrewStore.getState();
  for (const load of [crew.loadStatuses, crew.loadActivity, crew.loadPolls, crew.loadRides, crew.loadPacking]) {
    load(crewId).catch(() => {});
  }
}

export async function blockUser(userId: string, crewId: string): Promise<void> {
  await useModerationStore.getState().block(userId);
  useLiveLocationStore.getState().removePeer(userId);
  await reloadCrewLists(crewId);
}

export async function unblockUser(userId: string, crewId: string): Promise<void> {
  await useModerationStore.getState().unblock(userId);
  await reloadCrewLists(crewId);
}
