// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * User blocks and user reports (migration 125). A block is one-way: the blocker stops seeing the blocked user.
 * `notBlockedBy` is the SQL predicate the crew read stores add for a viewer.
 */

import type { Pool } from 'pg';
import { isoOrNull } from '../connection';
import { decodeTimeIdCursor, encodeTimeIdCursor, takePage } from '../../pagination';
import { REPORT_REASONS } from '../../schemas/moderation';

type ReportReason = (typeof REPORT_REASONS)[number];
export type ReportStatus = 'open' | 'actioned' | 'dismissed';

export interface ReportInput {
  id: string;
  reporterId: string;
  reportedUserId: string;
  reporterUsername: string;
  reportedUsername: string;
  crewId: string;
  crewName: string;
  reason: ReportReason;
  details: string;
}

const COLUMN_NAME = /^[a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)?$/i;
const PLACEHOLDER = /^\$\d+$/;

/**
 * `NOT EXISTS` predicate that hides rows whose author the viewer blocked.
 * Both arguments are literals from the calling store, never user input; a mismatch throws.
 */
export function notBlockedBy(authorColumn: string, viewerParam: string): string {
  if (!COLUMN_NAME.test(authorColumn) || !PLACEHOLDER.test(viewerParam)) {
    throw new Error('notBlockedBy needs a column name and a $n placeholder');
  }
  return `NOT EXISTS (SELECT 1 FROM user_blocks ub WHERE ub.blocker_id = ${viewerParam} AND ub.blocked_id = ${authorColumn})`;
}

const REPORT_COLUMNS = `id, reporter_id, reported_user_id, reporter_username, reported_username, crew_id, crew_name,
  reason, details, status, resolution_note, resolved_at, created_at`;

function mapReport(r: any) {
  return {
    id: r.id as string,
    reporterId: r.reporter_id as string | null,
    reportedUserId: r.reported_user_id as string | null,
    reporterUsername: r.reporter_username as string,
    reportedUsername: r.reported_username as string,
    crewId: r.crew_id as string | null,
    crewName: r.crew_name as string,
    reason: r.reason as ReportReason,
    details: r.details as string,
    status: r.status as ReportStatus,
    resolutionNote: r.resolution_note as string | null,
    resolvedAt: isoOrNull(r.resolved_at),
    createdAt: isoOrNull(r.created_at) as string,
  };
}

export function createModerationStore(pool: Pool) {
  return {
    async blockedIds(blockerId: string): Promise<string[]> {
      const { rows } = await pool.query('SELECT blocked_id FROM user_blocks WHERE blocker_id = $1', [blockerId]);
      return rows.map((r) => r.blocked_id);
    },

    async block(blockerId: string, blockedId: string): Promise<void> {
      await pool.query('INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [blockerId, blockedId]);
    },

    async unblock(blockerId: string, blockedId: string): Promise<void> {
      await pool.query('DELETE FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2', [blockerId, blockedId]);
    },

    async listBlocks(blockerId: string, limit = 200) {
      const { rows } = await pool.query(
        `
  SELECT
    b.blocked_id,
    u.username,
    u.display_name AS name,
    b.created_at
  FROM
    user_blocks b
    JOIN users u ON u.id = b.blocked_id
    AND u.deleted_at IS NULL
  WHERE
    b.blocker_id = $1
  ORDER BY
    b.created_at DESC,
    b.blocked_id DESC
  LIMIT
    $2
`,
        [blockerId, limit],
      );
      return rows.map((r) => ({
        userId: r.blocked_id as string,
        username: r.username as string,
        name: r.name as string | null,
        createdAt: isoOrNull(r.created_at) as string,
      }));
    },

    /** A repeat open report (same reporter, target and crew) returns the existing id with `created: false`. */
    async createReport(input: ReportInput): Promise<{ id: string; created: boolean }> {
      // A second pass covers an admin closing the open report between the skipped insert and the select.
      for (let attempt = 0; attempt < 2; attempt++) {
        const inserted = await pool.query(
          `INSERT INTO user_reports (id, reporter_id, reported_user_id, reporter_username, reported_username, crew_id, crew_name, reason, details)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           ON CONFLICT (reporter_id, reported_user_id, crew_id) WHERE status = 'open' DO NOTHING
           RETURNING id`,
          [input.id, input.reporterId, input.reportedUserId, input.reporterUsername, input.reportedUsername, input.crewId, input.crewName, input.reason, input.details],
        );
        if (inserted.rows[0]) return { id: inserted.rows[0].id, created: true };
        const existing = await pool.query(
          `SELECT id FROM user_reports WHERE reporter_id = $1 AND reported_user_id = $2 AND crew_id = $3 AND status = 'open'`,
          [input.reporterId, input.reportedUserId, input.crewId],
        );
        if (existing.rows[0]) return { id: existing.rows[0].id, created: false };
      }
      throw new Error('createReport: open report vanished twice while reading it back');
    },

    async listReports({ status = 'open', cursor, limit = 50 }: { status?: ReportStatus | 'all'; cursor?: unknown; limit?: number } = {}) {
      const params: unknown[] = [status, limit + 1];
      let cursorClause = '';
      const decoded = decodeTimeIdCursor(cursor);
      if (decoded) {
        cursorClause = 'AND (created_at, id) < ($3::timestamptz, $4)';
        params.push(decoded.createdAt, decoded.id);
      }
      const { rows } = await pool.query(
        `SELECT ${REPORT_COLUMNS} FROM user_reports
         WHERE ($1 = 'all' OR status = $1) ${cursorClause}
         ORDER BY created_at DESC, id DESC
         LIMIT $2`,
        params,
      );
      const page = takePage(rows, limit, (r) => encodeTimeIdCursor(r.created_at, r.id));
      return { items: page.items.map(mapReport), nextCursor: page.nextCursor };
    },

    /** Closes an open report. Returns null when the report is missing or already closed. */
    async resolveReport({ id, status, note, adminId }: { id: string; status: 'actioned' | 'dismissed'; note?: string | null; adminId: string }) {
      const { rows } = await pool.query(
        `UPDATE user_reports SET status = $2, resolution_note = $3, resolved_by = $4, resolved_at = NOW()
         WHERE id = $1 AND status = 'open'
         RETURNING ${REPORT_COLUMNS}`,
        [id, status, note || null, adminId],
      );
      return rows[0] ? mapReport(rows[0]) : null;
    },
  };
}
