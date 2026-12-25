// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.
/**
 * Notice to the support inbox when a member reports another member. It carries only the report id and reason:
 * usernames, the crew and what the reporter wrote stay in the admin queue, so the mailbox never outlives the
 * 12-month report retention (runRetention purges the row).
 */
import { noticeMailHtml, sendEmail } from './email';

// shortcut: the support address is a constant here; move it to config when a second inbox exists.
export const SUPPORT_INBOX = 'support@festie.us';

export interface ReportNotice {
  id: string;
  reason: string;
}

const WHERE = 'Review it in the admin screen, on the Reports tab.';
const summary = (report: ReportNotice) => `Report ${report.id}: ${report.reason}.`;
const adminUrl = (origin = 'https://festie.us') => `${origin.replace(/\/+$/, '')}/admin`;

export function buildReportNoticeText(report: ReportNotice, origin?: string): string {
  return [summary(report), '', WHERE, adminUrl(origin)].join('\n');
}

/** The same words in the frame of every Festie mail. */
export function buildReportNoticeHtml(report: ReportNotice, origin?: string): string {
  return noticeMailHtml({
    heading: 'A member was reported',
    lines: [summary(report), WHERE],
    cta: 'Open admin',
    url: adminUrl(origin),
    footer: 'You get this email because it goes to the Festie support inbox.',
  });
}

export async function sendReportNoticeEmail({ report, config, log }: { report: ReportNotice; config: any; log: any }): Promise<boolean> {
  return sendEmail({
    to: SUPPORT_INBOX,
    subject: `Member report ${report.id}: ${report.reason}`,
    html: buildReportNoticeHtml(report, config?.PUBLIC_ORIGIN),
    text: buildReportNoticeText(report, config?.PUBLIC_ORIGIN),
    idempotencyKey: `moderation-report:${report.id}`,
    config,
    log,
    dedupe: false,
    type: 'moderation_report',
  });
}
