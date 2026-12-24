import type { Pool } from 'pg';
import { randomUUID } from 'crypto';
import { buildUpdate } from '../utils';
import { notBlockedBy } from './moderation';
import { crewNameSql } from '../../helpers/crew-name';

/**
 * An item with its claim. The crew_members join drops a holder who left the
 * crew, so their item opens up without a cleanup job (as ride seats do).
 */
const ITEM_COLUMNS = `
          pi.id,
          pi.crew_id,
          pi.created_by,
          pi.label,
          cm.user_id AS brought_by,
          (pi.claimed AND cm.user_id IS NOT NULL) AS claimed,
          (pi.packed AND cm.user_id IS NOT NULL) AS packed,
          pi.created_at`;
const HOLDER_JOIN = `LEFT JOIN crew_members cm ON cm.user_id = pi.brought_by
          AND cm.crew_id = pi.crew_id`;

export function createCrewPackingStore(pool: Pool) {
  // M2 logistics: Crew packing board store. Mirrors the meetingPoints sub-store
  // factory return — a flat per-crew checklist of items ("who's bringing what").
  const crewPacking = {
    async create(data: any) {
      await pool.query(
        `
        INSERT INTO
          crew_packing_items (
            id,
            crew_id,
            created_by,
            label,
            brought_by,
            claimed,
            created_at
          )
        VALUES
          ($1, $2, $3, $4, $5, $6, NOW())
      `,
        [data.id, data.crewId, data.createdBy, data.label, data.broughtBy || null, data.claimed === true],
      );
      return crewPacking.getById(data.id);
    },

    // One multi-row INSERT for a template or pasted list. Rows come back open.
    async createMany(crewId: string, createdBy: string, labels: string[]) {
      if (labels.length === 0) return [];
      const params: any[] = [crewId, createdBy];
      const values = labels.map((label) => {
        params.push('pack-' + randomUUID(), label);
        return `($${params.length - 1}, $1, $2, $${params.length}, NULL, false, false, NOW())`;
      });
      const result = await pool.query(
        `
        INSERT INTO
          crew_packing_items (id, crew_id, created_by, label, brought_by, claimed, packed, created_at)
        VALUES
          ${values.join(', ')}
        RETURNING
          id,
          crew_id,
          created_by,
          label,
          brought_by,
          claimed,
          packed,
          created_at
      `,
        params,
      );
      return result.rows;
    },

    async listByCrew(crewId: string, viewerId?: string) {
      const params = viewerId ? [crewId, viewerId] : [crewId];
      const result = await pool.query(
        `
        SELECT ${ITEM_COLUMNS},
          ${crewNameSql('u')} AS creator_name
        FROM
          crew_packing_items pi
          JOIN users u ON u.id = pi.created_by
          AND u.deleted_at IS NULL
          ${HOLDER_JOIN}
        WHERE
          pi.crew_id = $1
          ${viewerId ? `AND ${notBlockedBy('pi.created_by', '$2')}` : ''}
        ORDER BY
          claimed ASC,
          pi.created_at ASC
      `,
        params,
      );
      return result.rows;
    },

    // With `claimantId` the write is a claim: it applies only while no other crew
    // member holds the item, else it returns 'taken' (also when the row is gone).
    async update(id: string, fields: Record<string, any>, claimantId?: string) {
      const sets: Array<[string, unknown]> = [];
      for (const [key, val] of Object.entries(fields)) {
        const col = (
          {
            label: 'label',
            broughtBy: 'brought_by',
            claimed: 'claimed',
            packed: 'packed',
          } as Record<string, string>
        )[key];
        if (col) {
          sets.push([col, val]);
        }
      }
      if (sets.length === 0) return null;
      const extraWhere = claimantId
        ? `(claimed IS NOT TRUE OR NOT EXISTS (SELECT 1 FROM crew_members cm WHERE cm.crew_id = crew_packing_items.crew_id AND cm.user_id = crew_packing_items.brought_by AND cm.user_id <> $${sets.length + 2}))`
        : '';
      const q = buildUpdate('crew_packing_items', sets, id, { extraWhere });
      const result = await pool.query(q.text, claimantId ? [...q.values, claimantId] : q.values);
      if (claimantId && result.rowCount === 0) return 'taken';
      return crewPacking.getById(id);
    },

    async delete(id: string) {
      await pool.query('DELETE FROM crew_packing_items WHERE id = $1', [id]);
    },

    async getById(id: string) {
      const result = await pool.query(
        `
        SELECT ${ITEM_COLUMNS}
        FROM
          crew_packing_items pi
          ${HOLDER_JOIN}
        WHERE
          pi.id = $1
      `,
        [id],
      );
      return result.rows[0] || null;
    },

    async countByCrew(crewId: string) {
      const result = await pool.query('SELECT COUNT(*)::int AS count FROM crew_packing_items WHERE crew_id = $1', [
        crewId,
      ]);
      return result.rows[0].count;
    },
  };

  return crewPacking;
}
