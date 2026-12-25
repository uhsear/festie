import { api, ApiClientError } from './api';
import type { Artist, Festival } from '../types/domain';
import type { ChecklistItem, DeleteImpact, FestivalIssue } from '../utils/festivalAdmin';
import type { ScheduleNotice } from '../utils/notificationSettings';

export interface AdminFestivalSummary {
  id: string;
  name: string;
  location?: string;
  stageCount: number;
  dayCount: number;
  startDate: string;
  endDate: string;
  seriesId?: string | null;
  published: boolean;
  updatedAt: string;
}

export interface ArchivedFestival {
  id: string;
  name: string;
  location?: string;
  deletedAt: string;
  publishedAt: string | null;
}

// Rows keep an index signature: the editors carry fields they do not read through a save.
interface AdminStage {
  id: string;
  name: string;
  color: string;
  [key: string]: unknown;
}
interface AdminSet {
  id: string;
  artist?: string;
  stageId?: string;
  startTime?: string | null;
  endTime?: string | null;
  artists?: Artist[];
  [key: string]: unknown;
}
// The list endpoint omits day ids, so every day field is optional.
interface AdminDay {
  id?: string;
  label?: string;
  date?: string;
  sets?: AdminSet[];
  [key: string]: unknown;
}

export type AdminFestivalDetail = Festival & {
  stages: AdminStage[];
  days: AdminDay[];
  publishedAt: string | null;
  updatedByUsername: string | null;
  checklist: ChecklistItem[];
  /** Only a member's festival reads: the state of the review request (plan-v3 5.6). */
  publishRequestedAt?: string | null;
  publishReviewNote?: string | null;
};

/** `admin` is the platform admin API. `manage` is the organizer API, which forwards the same festival routes. */
export type FestivalScope = 'admin' | 'manage';

const festivalPath = (id: string, scope: FestivalScope = 'admin') => `/${scope}/festivals/${encodeURIComponent(id)}`;

export const fetchAdminFestivals = () => api.get<AdminFestivalSummary[]>('/admin/festivals');

export const fetchArchivedFestivals = () => api.get<ArchivedFestival[]>('/admin/festivals/archived');

export const fetchAdminFestival = (id: string, scope: FestivalScope = 'admin') =>
  api.get<AdminFestivalDetail>(festivalPath(id, scope));

export const fetchDeleteImpact = (id: string, scope: FestivalScope = 'admin') =>
  api.get<DeleteImpact>(`${festivalPath(id, scope)}/impact`);

/** `review` marks an approval from the review queue: the server answers 409 when no request waits any more. */
export const publishFestival = (id: string, scope: FestivalScope = 'admin', { review = false } = {}) =>
  api.post<{ publishedAt: string; checklist: ChecklistItem[] }>(`${festivalPath(id, scope)}/publish${review ? '?review=1' : ''}`);

export const restoreFestival = (id: string) =>
  api.post<{ id: string; published: boolean }>(`${festivalPath(id)}/restore`);

export const fetchAdminEnv = () => api.get<{ label: string | null }>('/admin/env');

export function issuesFromError(err: unknown): FestivalIssue[] {
  if (!(err instanceof ApiClientError)) return [];
  const issues = err.details?.issues;
  return Array.isArray(issues) ? (issues as FestivalIssue[]) : [];
}

export function checklistFromError(err: unknown): ChecklistItem[] | null {
  if (!(err instanceof ApiClientError) || err.code !== 'PUBLISH_BLOCKED') return null;
  const checklist = err.details?.checklist;
  return Array.isArray(checklist) ? (checklist as ChecklistItem[]) : null;
}

interface FestivalSaveResult {
  /** The version this save wrote. The reloaded festival has the same one while nothing else was written. */
  updatedAt?: string;
  scheduleNotice?: ScheduleNotice;
  venueGuessed?: boolean;
  /** True for a save sent with `dryRun`: nothing was written. */
  dryRun?: boolean;
  /** A verified organization's moved-set alert runs left this hour (dry run only). */
  runsLeft?: number;
}

export const updateAdminFestival = (id: string, body: unknown, scope: FestivalScope = 'admin') =>
  api.put<FestivalSaveResult | undefined>(festivalPath(id, scope), body);

export const createAdminFestival = (body: unknown) =>
  api.post<{ id?: string; venueGuessed?: boolean }>('/admin/festivals', body);

export const deleteAdminFestival = (id: string, scope: FestivalScope = 'admin') =>
  api.delete<void>(festivalPath(id, scope));
