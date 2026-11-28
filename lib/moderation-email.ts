// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.
/**
 * Notice to the support inbox when a member reports another member. Plain text only, and no member email
 * address: the admin screen holds the case, this mail only says that one exists.
 */
import { sendEmail } from './email';

// shortcut: the support address is a constant here; move it to config when a second inbox exists.
const SUPPORT_INBOX = 'support@festie.us';

export interface ReportNotice {
  id: string;
  reason: string;
  reporterUsername: string;
  reportedUsername: string;
  crewName: string;
  details: string;
}

export function buildReportNoticeText(report: ReportNotice): string {
  return [
    `A member reported another member (report ${report.id}).`,
    '',
    `Reason: ${report.reason}`,
    `Reporter: ${report.reporterUsername}`,
    `Reported: ${report.reportedUsername}`,
    `Crew: ${report.crewName}`,
    `Details: ${report.details || '(none)'}`,
    '',
    'Review it in the admin screen, on the Reports tab.',
  ].join('\n');
}

export async function sendReportNoticeEmail({ report, config, log }: { report: ReportNotice; config: any; log: any }): Promise<boolean> {
  return sendEmail({
    to: SUPPORT_INBOX,
    subject: `Member report ${report.id}: ${report.reason}`,
    text: buildReportNoticeText(report),
    idempotencyKey: `moderation-report:${report.id}`,
    config,
    log,
    dedupe: false,
    type: 'moderation_report',
  });
}
