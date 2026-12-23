import { MODERATION_COPY } from '../constants/moderationCopy';
import type { ReportReason, ReportStatus, SetReportReason, UserReport } from '../types/moderation';

// The words of an admin report row, for web and mobile.

export const REPORT_STATUS_FILTERS: { id: ReportStatus; label: string }[] = [
  { id: 'open', label: 'Open' },
  { id: 'actioned', label: 'Actioned' },
  { id: 'dismissed', label: 'Dismissed' },
];

export function reportReasonLabel(report: UserReport): string {
  const label = report.setId
    ? MODERATION_COPY.setReasonLabels[report.reason as SetReportReason]
    : MODERATION_COPY.reasonLabels[report.reason as ReportReason];
  return label ?? report.reason;
}

/** What the report is about: the set, or else the member. */
export function reportSubject(report: UserReport): string {
  return report.setId ? report.setLabel : report.reportedUsername;
}

export function reportSubLine(report: UserReport): string {
  return report.setId
    ? `Set: ${report.setLabel} · By: ${report.reporterUsername}`
    : `Reported: ${report.reportedUsername} · By: ${report.reporterUsername} · Crew: ${report.crewName}`;
}
