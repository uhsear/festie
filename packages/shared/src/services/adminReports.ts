import { api } from './api';
import type { ReportStatus, UserReport } from '../types/moderation';

// The admin report queue (routes/admin-reports.ts, /admin/reports).

export interface AdminReportPage {
  items: UserReport[];
  nextCursor: string | null;
}

export const fetchAdminReports = (status: ReportStatus | 'all' = 'open', cursor?: string | null, limit = 50) => {
  const params = new URLSearchParams({ status, limit: String(limit) });
  if (cursor) params.set('cursor', cursor);
  return api.get<AdminReportPage>(`/admin/reports?${params.toString()}`);
};

export const resolveAdminReport = (id: string, status: 'actioned' | 'dismissed', note?: string) =>
  api.post<{ id: string; status: 'actioned' | 'dismissed' }>(
    `/admin/reports/${encodeURIComponent(id)}/resolve`,
    note ? { status, note } : { status },
  );
