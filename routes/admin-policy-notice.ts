// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.
/**
 * Admin policy-notice email. Mounts: POST /policy-notice
 * dry-run counts the recipients and returns no addresses. send needs a recent re-auth,
 * mails in small batches with a pause for the Resend rate limit, and records each success in
 * policy_notice_sends so a re-run never mails a user twice. The first send of a noticeId pins its content hash in
 * policy_notices, and only one notice may be sent in any 24 hours, so a reused or second id cannot mail new text.
 */
import type { AdminMountArgs } from '../lib/types/admin-ctx.js';
import { createHash } from 'node:crypto';
import { AUDIT_ACTIONS } from '../lib/audit-actions.js';
import { createAdminAuditWriter } from '../lib/audit-middleware.js';
import { sendPolicyNoticeEmail } from '../lib/email.js';

const BATCH_SIZE = 5;
const BATCH_DELAY_MS = 1100;
// One HTTP request must finish inside the proxy timeout (about 100 s). The rest goes out on the next call.
const MAX_PER_CALL = 250;

export default function mountAdminPolicyNoticeRoutes({ router, deps, ctx }: AdminMountArgs<'adminWriteLimit'>): void {
  const { log, config, setNoStore, sendSuccess, sendError, ErrorCodes, adminAuth, stores, schemas, validate, requireRecentAuth, getRequestIp, rateLimit } = deps;
  const { adminWriteLimit } = ctx;
  const writeAdminAudit = createAdminAuditWriter({ stores, log, getRequestIp });
  const sendNotice = deps.sendPolicyNoticeEmail ?? sendPolicyNoticeEmail;
  const delayMs = deps.policyNoticeBatchDelayMs ?? BATCH_DELAY_MS;
  const sleep = (ms: number) => (ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve());

  // Dry-run keeps the shared admin write limit; only a send takes the tight one.
  const onlyMode = (mode: string, middleware: any) => (req: any, res: any, next: any) => (req.validatedBody.mode === mode ? middleware(req, res, next) : next());
  const sendOnlyReauth = (req: any, res: any, next: any) => (req.validatedBody.mode === 'send' ? requireRecentAuth(req, res, next) : next());

  async function sendBatches(noticeId: string, { subject, text, html }: any, progress: { sent: number; failed: number }) {
    let lastId = '';
    while (progress.sent + progress.failed < MAX_PER_CALL) {
      // Keyset on id: a failed user is not in the ledger but is passed over, so the loop always ends.
      const rows = await stores.policyNotices.eligibleBatch(noticeId, lastId, BATCH_SIZE);
      const last = rows[rows.length - 1];
      if (!last) break;
      lastId = last.id;
      const results = await Promise.all(
        rows.map(async (row: any) => {
          const ok = await sendNotice({ to: row.email, subject, text, html, idempotencyKey: `${noticeId}:${row.id}`, config, log });
          if (!ok) return false;
          try {
            await stores.policyNotices.recordSend(noticeId, row.id);
          } catch (error: any) {
            // Mailed but not recorded: a re-run would mail this user again, so say so loudly.
            log.error('policy notice ledger write failed', { noticeId, userId: row.id, error: error?.message });
          }
          return true;
        }),
      );
      for (const ok of results) ok ? progress.sent++ : progress.failed++;
      await sleep(delayMs);
    }
  }

  // failClosed: no mail may go out without the row that names who started it.
  function writeAudit(req: any, res: any, action: string, noticeId: string, details: object, status: 'success' | 'failure') {
    return writeAdminAudit(req, res, { action, targetType: 'policy_notice', targetId: noticeId, details: { noticeId, ...details }, status, failClosed: true });
  }

  router.post('/policy-notice', adminAuth, validate(schemas.policyNotice), onlyMode('dry-run', adminWriteLimit), onlyMode('send', rateLimit(2, 'policy-notice')), sendOnlyReauth, async (req: any, res: any) => {
    const { noticeId, mode, subject, text, html } = req.validatedBody;
    let lock: { held: boolean; release(): Promise<void> } | null = null;
    let started = false;
    const progress = { sent: 0, failed: 0 };
    try {
      setNoStore(res);
      const skipped = await stores.policyNotices.countSent(noticeId);
      if (mode === 'dry-run') {
        return sendSuccess(res, { mode, recipients: await stores.policyNotices.countEligible(noticeId), skipped });
      }

      const sendLock = await stores.policyNotices.acquireSendLock();
      lock = sendLock;
      if (!sendLock.held) return sendError(res, 409, 'A policy notice is already being sent. Wait for it to finish.', ErrorCodes.ALREADY_EXISTS);

      // A different notice inside 24 hours is refused: a stolen admin session cannot fan out several mailings.
      if (await stores.policyNotices.hasOtherRecentSend(noticeId)) return sendError(res, 409, 'Another policy notice was sent in the last 24 hours. Wait, or continue that notice.', ErrorCodes.ALREADY_EXISTS);

      // The first send pins the content; a later send of the same noticeId must match it.
      const actor = req.user?.userId || 'admin';
      const contentHash = createHash('sha256').update(`${subject}
${text}
${html ?? ''}`).digest('hex');
      const pinnedHash = await stores.policyNotices.pinContent(noticeId, contentHash, subject, actor);
      if (pinnedHash !== contentHash) return sendError(res, 409, 'content differs from the first send of this noticeId', ErrorCodes.ALREADY_EXISTS);

      // Written before the first mail, so a crash mid-run still leaves a record of who started it.
      await writeAudit(req, res, AUDIT_ACTIONS.POLICY_NOTICE_STARTED, noticeId, { subject, contentHash }, 'success');
      started = true;

      await sendBatches(noticeId, { subject, text, html }, progress);
      const { sent, failed } = progress;
      const remaining = await stores.policyNotices.countEligible(noticeId);
      log.info('policy notice sent', { noticeId, sent, failed, skipped, remaining });
      await writeAudit(req, res, AUDIT_ACTIONS.POLICY_NOTICE_SENT, noticeId, { subject, sent, failed, skipped, remaining }, failed > 0 ? 'failure' : 'success');
      return sendSuccess(res, { mode, sent, failed, skipped, remaining });
    } catch (error: any) {
      log.error('policy notice failed', { noticeId, error: error?.message });
      if (started) {
        try {
          await writeAudit(req, res, AUDIT_ACTIONS.POLICY_NOTICE_SENT, noticeId, { subject, sent: progress.sent, failed: progress.failed, error: error?.message }, 'failure');
        } catch (auditError: any) {
          log.error('policy notice failure audit write failed', { noticeId, error: auditError?.message });
        }
      }
      return sendError(res, 500, 'The policy notice stopped part way. Run a dry run to see who is left; users already sent are not mailed again.', ErrorCodes.INTERNAL_ERROR);
    } finally {
      if (lock) {
        // The store destroys a session that kept the lock instead of returning it to the pool.
        try {
          await lock.release();
        } catch (error: any) {
          log.warn('policy notice unlock failed', { error: error?.message });
        }
      }
    }
  });
}
