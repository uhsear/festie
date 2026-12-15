// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.
/**
 * Notice to the support inbox when a member reports another member. Plain text, and only the report id and reason:
 * usernames, the crew and what the reporter wrote stay in the admin queue, so the mailbox never outlives the
 * 12-month report retention (runRetention purges the row).
 */
import { sendEmail } from './email';

// shortcut: the support address is a constant here; move it to config when a second inbox exists.
export const SUPPORT_INBOX = 'support@festie.us';

export interface ReportNotice {
  id: string;
  reason: string;
}

export function buildReportNoticeText(report: ReportNotice, origin = 'https://festie.us'): string {
  return [`Report ${report.id}: ${report.reason}.`, '', 'Review it in the admin screen, on the Reports tab.', `${origin.replace(/\/+$/, '')}/admin`].join('\n');
}

export async function sendReportNoticeEmail({ report, config, log }: { report: ReportNotice; config: any; log: any }): Promise<boolean> {
  return sendEmail({
    to: SUPPORT_INBOX,
    subject: `Member report ${report.id}: ${report.reason}`,
    text: buildReportNoticeText(report, config?.PUBLIC_ORIGIN),
    idempotencyKey: `moderation-report:${report.id}`,
    config,
    log,
    dedupe: false,
    type: 'moderation_report',
  });
}
