export const REPORT_REASONS = ['harassment', 'inappropriate', 'spam', 'impersonation', 'safety', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export type ReportStatus = 'open' | 'actioned' | 'dismissed';

export const REPORT_DETAILS_MAX = 500;

export interface BlockedUser {
  userId: string;
  username: string;
  name: string | null;
  createdAt: string;
}

/** One row of the admin report queue. It holds usernames, never email addresses. */
export interface UserReport {
  id: string;
  reporterUsername: string;
  reportedUsername: string;
  reportedUserId: string | null;
  crewId: string | null;
  crewName: string;
  reason: ReportReason;
  /** Plain text. Render it as text, never as markup. */
  details: string;
  status: ReportStatus;
  resolutionNote: string | null;
  createdAt: string;
  resolvedAt: string | null;
}
