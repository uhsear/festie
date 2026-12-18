import { useQuery } from '@tanstack/react-query';
import { fetchAdminFestivals } from '@festie/shared/services/festivalAdmin';
import { fetchAdminCrews } from '@festie/shared/services/admin';
import { fetchManageFestivals, fetchManageOrganization } from '@festie/shared/services/organizer';
import { fetchOrganizations, fetchOrganization, fetchReviewQueue } from '@festie/shared/services/adminOrganizations';
import { fetchArtistSuggestions } from '@festie/shared/services/adminArtistSuggestions';
import { fetchArtistReview } from '@festie/shared/services/adminArtistReview';
import { searchArtists } from '@festie/shared/services/adminArtists';
import { fetchAdminReports } from '@festie/shared/services/adminReports';

export const adminKeys = {
  dashboard: ['admin', 'dashboard'] as const,
  festivals: ['admin', 'festivals'] as const,
  festival: (id: string) => ['admin', 'festival', id] as const,
  manageFestivals: ['admin', 'manage-festivals'] as const,
  organizations: ['admin', 'organizations'] as const,
  manageOrganization: (id: string) => ['manage', 'organization', id] as const,
  organization: (id: string) => ['admin', 'organization', id] as const,
  reviewQueue: ['admin', 'review-queue'] as const,
  artistSuggestions: ['admin', 'artist-suggestions'] as const,
  artistReview: ['admin', 'artist-review'] as const,
  crews: ['admin', 'crews'] as const,
  artistSearch: (q: string) => ['admin', 'artist-search', q] as const,
  // Under the keys the Reports and Artist review tabs invalidate, so a decision refreshes the badge and the Find list.
  openReportCount: ['admin', 'reports', 'open-count'] as const,
  artistReviewCount: ['admin', 'artist-review', 'count'] as const,
  audit: (filters: unknown, cursor: unknown) => ['admin', 'audit', filters, cursor] as const,
  analytics: (festivalId?: string | null) => ['admin', 'analytics', festivalId ?? 'all'] as const,
  growth: ['admin', 'growth'] as const,
  pickInsight: (festivalId: string) => ['admin', 'pick-insight', festivalId] as const,
};

/** Admin reads stay fresh for a minute and are never retried or persisted. */
export const ADMIN_QUERY_OPTIONS = { staleTime: 60_000, retry: false } as const;

export function useAdminFestivals(enabled = true) {
  return useQuery({ queryKey: adminKeys.festivals, queryFn: fetchAdminFestivals, enabled, ...ADMIN_QUERY_OPTIONS });
}

/** The festivals of the signed-in organizer's organizations (GET /manage/festivals). */
export function useManageFestivals(enabled = true) {
  return useQuery({ queryKey: adminKeys.manageFestivals, queryFn: fetchManageFestivals, enabled, ...ADMIN_QUERY_OPTIONS });
}

/** One organization as its own member sees it: profile, team and storage (GET /manage/organizations/:id). */
export function useManageOrganization(id: string | null) {
  return useQuery({
    queryKey: adminKeys.manageOrganization(id ?? ''),
    queryFn: () => fetchManageOrganization(id!),
    enabled: !!id,
    ...ADMIN_QUERY_OPTIONS,
  });
}

export function useOrganizations(enabled = true) {
  return useQuery({ queryKey: adminKeys.organizations, queryFn: fetchOrganizations, enabled, ...ADMIN_QUERY_OPTIONS });
}

export function useOrganization(id: string | null) {
  return useQuery({
    queryKey: adminKeys.organization(id ?? ''),
    queryFn: () => fetchOrganization(id!),
    enabled: !!id,
    ...ADMIN_QUERY_OPTIONS,
  });
}

export function useReviewQueue(enabled = true) {
  return useQuery({ queryKey: adminKeys.reviewQueue, queryFn: fetchReviewQueue, enabled, ...ADMIN_QUERY_OPTIONS });
}

/** The pending organizer suggestions for artists (GET /admin/artists/suggestions). */
export function useArtistSuggestions() {
  return useQuery({ queryKey: adminKeys.artistSuggestions, queryFn: () => fetchArtistSuggestions('pending'), ...ADMIN_QUERY_OPTIONS });
}

/** One page of the pending artist review queue (GET /admin/artists/review). */
export function useArtistReview(offset: number, limit: number) {
  return useQuery({
    queryKey: [...adminKeys.artistReview, offset, limit] as const,
    queryFn: () => fetchArtistReview('pending', limit, offset),
    ...ADMIN_QUERY_OPTIONS,
  });
}

/** How many artist review items wait (GET /admin/artists/review, one row, the total). */
export function usePendingArtistReviewCount(enabled = true) {
  return useQuery({
    queryKey: adminKeys.artistReviewCount,
    queryFn: () => fetchArtistReview('pending', 1, 0),
    select: (page) => page.total,
    enabled,
    ...ADMIN_QUERY_OPTIONS,
  });
}

/** How many reports are open. `more` is true when a next page exists, so the count is a floor. */
export function useOpenReportCount(enabled = true) {
  return useQuery({
    queryKey: adminKeys.openReportCount,
    queryFn: () => fetchAdminReports('open'),
    select: (page) => ({ count: page.items.length, more: page.nextCursor !== null }),
    enabled,
    ...ADMIN_QUERY_OPTIONS,
  });
}

export function useAdminCrews(enabled = true) {
  return useQuery({ queryKey: adminKeys.crews, queryFn: fetchAdminCrews, enabled, ...ADMIN_QUERY_OPTIONS });
}

/** Artists whose name matches `q` (GET /admin/artists?q=), for the Find palette. */
export function useAdminArtistSearch(q: string, enabled = true) {
  return useQuery({ queryKey: adminKeys.artistSearch(q), queryFn: () => searchArtists(q), enabled: enabled && q.length >= 2, ...ADMIN_QUERY_OPTIONS });
}

/** The first page of open member reports (GET /admin/reports), for the Find palette. Shares the badge's key, so one request serves both. */
export function useOpenReports(enabled = true) {
  return useQuery({ queryKey: adminKeys.openReportCount, queryFn: () => fetchAdminReports('open'), enabled, ...ADMIN_QUERY_OPTIONS });
}
