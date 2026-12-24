import { randomUUID } from 'crypto';
import type { Pool } from 'pg';

import { toCents } from '../../helpers/export-utils.js';
import { DELETED_USER_ID } from './users.js';
import { crewNameSql } from '../../helpers/crew-name.js';

/**
 * A single member's net position in a crew ledger, in integer cents.
 *   balanceCents > 0  → the crew owes them (creditor)
 *   balanceCents < 0  → they owe the crew (debtor)
 */
export interface BalanceCents {
  userId: string;
  username: string;
  balanceCents: number;
}

/**
 * A directed transfer that settles part of the ledger: `from` pays `to`.
 * Amount is always positive integer cents.
 */
export interface Settlement {
  fromUserId: string;
  fromName: string;
  toUserId: string;
  toName: string;
  amountCents: number;
}

/**
 * Greedy min-cash-flow debt simplification, entirely in INTEGER CENTS.
 *
 * Splits members into creditors (owed money) and debtors (owe money), then
 * repeatedly matches the largest creditor against the largest debtor, emitting
 * a transfer for the smaller of the two magnitudes. This yields at most N-1
 * transfers for N non-zero members and never invents a stray penny: every
 * transfer reduces both sides by the same amount, so the ledger stays zero-sum.
 *
 * Pure function — no DB, no floats. `balances` is expected to be (near) zero-sum
 * (getBalances guarantees this); any residual ≤ ±1 cent is ignored.
 */
export function simplifyDebts(balances: BalanceCents[]): Settlement[] {
  // Sort largest-magnitude first so we knock out the biggest imbalances early.
  const creditors = balances
    .filter((b) => b.balanceCents > 0)
    .map((b) => ({ ...b, remaining: b.balanceCents }))
    .sort((a, b) => b.remaining - a.remaining);
  const debtors = balances
    .filter((b) => b.balanceCents < 0)
    .map((b) => ({ ...b, remaining: -b.balanceCents }))
    .sort((a, b) => b.remaining - a.remaining);

  const settlements: Settlement[] = [];
  let ci = 0;
  let di = 0;
  while (ci < creditors.length && di < debtors.length) {
    const creditor = creditors[ci]!;
    const debtor = debtors[di]!;
    const amountCents = Math.min(creditor.remaining, debtor.remaining);

    // Only emit a transfer worth more than a rounding penny. A sub-2-cent
    // residual is a zero-sum rounding artifact, not a real debt.
    if (amountCents > 1) {
      settlements.push({
        fromUserId: debtor.userId,
        fromName: debtor.username,
        toUserId: creditor.userId,
        toName: creditor.username,
        amountCents,
      });
    }

    creditor.remaining -= amountCents;
    debtor.remaining -= amountCents;
    if (creditor.remaining <= 1) ci++;
    if (debtor.remaining <= 1) di++;
  }

  return settlements;
}

const EXPENSE_COLUMN_NAMES = [
  'id',
  'crew_id',
  'paid_by',
  'description',
  'amount',
  'split_with',
  'category',
  'planned',
  'created_at',
  'split_amounts',
  'created_by',
  'updated_by',
  'updated_at',
  'confirmed_at',
  'disputed_at',
];
const EXPENSE_COLUMNS = EXPENSE_COLUMN_NAMES.join(', ');

// JSONB arrives parsed from pg; a string (old rows, mocks) is parsed here.
function parseJson(value: any, fallback: any) {
  if (typeof value !== 'string') return value ?? fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

// Equal split: base share to everyone, one extra cent to each of the first
// `remainder` ids in order, so the shares sum to the total.
function evenShares(amountCents: number, userIds: string[]): Array<[string, number]> {
  if (userIds.length === 0) return [];
  const baseShare = Math.floor(amountCents / userIds.length);
  let remainder = amountCents - baseShare * userIds.length;
  return userIds.map((uid) => {
    const owed = baseShare + (remainder > 0 ? 1 : 0);
    if (remainder > 0) remainder -= 1;
    return [uid, owed];
  });
}

interface LedgerRow {
  /** The stored payer: the placeholder once that account is hard-deleted. */
  paidBy: string;
  /** The real payer where the row still tells, else the same as paidBy. */
  payer: string;
  amountCents: number;
  /** Who the row is split between; null = the whole crew. */
  splitWith: string[] | null;
  /** Uneven shares that add up to amountCents, else null for an equal split. */
  splitAmounts: Record<string, number> | null;
}

function toLedgerRow(exp: any): LedgerRow {
  const amountCents = toCents(exp.amount);
  const map = parseJson(exp.split_amounts, null);
  const hasMap = map && typeof map === 'object' && !Array.isArray(map);
  const named: string[] = hasMap ? Object.keys(map) : parseJson(exp.split_with, []);
  const values: any[] = hasMap ? Object.values(map) : [];
  const valid = values.every((v) => Number.isInteger(v)) && values.reduce((sum, v) => sum + v, 0) === amountCents;
  // A hard delete replaces paid_by with the placeholder. Only the payer can record a settlement, so
  // created_by still names them there. On other rows created_by can be someone who logged it for the payer.
  const payerIsCreator = exp.paid_by === DELETED_USER_ID && exp.category === 'settlement' && exp.created_by;
  return {
    paidBy: exp.paid_by,
    payer: payerIsCreator ? exp.created_by : exp.paid_by,
    amountCents,
    splitWith: hasMap || named.length > 0 ? named : null,
    // A map that does not add up falls back to the equal split over its keys,
    // so bad data can never leave the ledger non-zero-sum.
    splitAmounts: hasMap && valid ? map : null,
  };
}

/**
 * What each current member and each settled leaver owes for one expense, in
 * integer cents. An empty result means the expense is skipped (nobody left to owe it).
 *
 * A settled leaver keeps exactly their own share. The share of any other person
 * who left is spread evenly over the current members in the split.
 *
 * packages/shared/src/utils/expenseSplit.ts (expenseShareCents) mirrors these rules, except for
 * settled leavers; tests/stores-expenses.test.ts and expenseSplit.test.ts share fixtures.
 */
function owedShares(
  { amountCents, splitWith, splitAmounts }: LedgerRow,
  members: Set<string>,
  settled: Set<string>,
): Array<[string, number]> {
  const ids = splitWith ?? [...members];
  const staying = ids.filter((id) => members.has(id));
  const own: Array<[string, number]> = splitAmounts
    ? ids.map((id) => [id, splitAmounts[id] ?? 0])
    : evenShares(amountCents, ids);
  const kept = own.filter(([id]) => settled.has(id) || (splitAmounts && members.has(id)));
  const pool = amountCents - kept.reduce((sum, [, share]) => sum + share, 0);
  return [...kept, ...evenShares(pool, staying)];
}

/** Net cents of every member and settled leaver. A row whose payer is neither is skipped. */
function ledgerNets(rows: LedgerRow[], members: Set<string>, settled: Set<string>): Map<string, number> {
  const nets = new Map([...members, ...settled].map((id) => [id, 0]));
  for (const row of rows) {
    // A payer who left has no balance row to credit. Skip the expense, as for a
    // departed split member's forgiven share, or the ledger stops summing to zero.
    if (!nets.has(row.payer)) continue;
    // The payer is credited share by share, so every row is zero-sum by construction.
    for (const [uid, share] of owedShares(row, members, settled)) {
      nets.set(uid, (nets.get(uid) ?? 0) - share);
      nets.set(row.payer, (nets.get(row.payer) ?? 0) + share);
    }
  }
  return nets;
}

/**
 * Balances of the current members. A person who left with a net of exactly zero
 * over the whole ledger stays in it, so leaving moves nobody else's balance.
 */
function memberNets(rows: LedgerRow[], members: Set<string>): Map<string, number> {
  // Nobody recorded who "the whole crew" was, so such a row leaves no leaver provably settled.
  const named = rows.some((r) => r.splitWith === null) ? [] : rows.flatMap((r) => [r.payer, ...(r.splitWith ?? [])]);
  let settled = new Set(named.filter((id) => !members.has(id)));
  let nets = ledgerNets(rows, members, settled);

  // An unknown deleted payer could be any leaver, except one whose own account still stands as a payer.
  const unknownPayer = rows.some((r) => r.payer === DELETED_USER_ID);
  const livePayers = new Set(rows.map((r) => r.paidBy));
  const provable = (id: string) => !unknownPayer || livePayers.has(id);
  let kept = [...settled].filter((id) => nets.get(id) === 0 && provable(id));
  // Dropping one person can unbalance another who was square only through them, so repeat until all are square.
  while (kept.length < settled.size) {
    settled = new Set(kept);
    nets = ledgerNets(rows, members, settled);
    kept = kept.filter((id) => nets.get(id) === 0);
  }
  return nets;
}

export function createExpensesStore(pool: Pool) {
  return {
    async create({
      crewId,
      paidBy,
      description,
      amount,
      splitWith,
      category = 'other',
      planned = false,
      createdBy = null,
      splitAmounts = null,
    }: any) {
      const id = randomUUID();
      const splitJson = JSON.stringify(splitWith || []);
      const { rows } = await pool.query(
        `INSERT INTO crew_expenses (id, crew_id, paid_by, description, amount, split_with, category, planned, created_at, created_by, split_amounts)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), $9, $10)
         RETURNING ${EXPENSE_COLUMNS}`,
        [
          id,
          crewId,
          paidBy,
          description,
          amount,
          splitJson,
          category,
          planned,
          createdBy,
          splitAmounts ? JSON.stringify(splitAmounts) : null,
        ],
      );
      return rows[0];
    },

    // Full replacement of an expense's editable fields (PUT). Records who edited.
    async update(
      id: string,
      { paidBy, description, amount, splitWith, splitAmounts = null, category, planned, updatedBy }: any,
    ) {
      const { rows } = await pool.query(
        `UPDATE crew_expenses
         SET paid_by = $2, description = $3, amount = $4, split_with = $5, split_amounts = $6,
             category = $7, planned = $8, updated_by = $9, updated_at = NOW()
         WHERE id = $1
         RETURNING ${EXPENSE_COLUMNS}`,
        [
          id,
          paidBy,
          description,
          amount,
          JSON.stringify(splitWith || []),
          splitAmounts ? JSON.stringify(splitAmounts) : null,
          category,
          planned,
          updatedBy,
        ],
      );
      return rows[0] || null;
    },

    // The payee's answer on a payment row. Setting one clears the other.
    async setConfirmation(id: string, received: boolean) {
      const { rows } = await pool.query(
        `UPDATE crew_expenses
         SET confirmed_at = CASE WHEN $2::boolean THEN NOW() ELSE NULL END,
             disputed_at = CASE WHEN $2::boolean THEN NULL ELSE NOW() END
         WHERE id = $1
         RETURNING ${EXPENSE_COLUMNS}`,
        [id, received],
      );
      return rows[0] || null;
    },

    async getCurrency(crewId: string): Promise<string> {
      const { rows } = await pool.query('SELECT currency FROM crews WHERE id = $1', [crewId]);
      return rows[0]?.currency || 'USD';
    },

    async setCurrency(crewId: string, currency: string) {
      await pool.query('UPDATE crews SET currency = $2 WHERE id = $1', [crewId, currency]);
    },

    // One settle-up reminder per (crew, creditor, debtor) per UTC day. True when
    // this call recorded it, false when one was already sent today.
    async recordReminder(crewId: string, fromUserId: string, toUserId: string): Promise<boolean> {
      const result = await pool.query(
        `INSERT INTO crew_expense_reminders (crew_id, from_user_id, to_user_id, sent_on)
         VALUES ($1, $2, $3, (NOW() AT TIME ZONE 'UTC')::date)
         ON CONFLICT DO NOTHING`,
        [crewId, fromUserId, toUserId],
      );
      return result.rowCount === 1;
    },

    // What a deleted account paid stays listed, like the rows of a member who left, but under the placeholder.
    // The split keeps its stored ids: clients work out the shares from them.
    async getByCrew(crewId: string) {
      const { rows } = await pool.query(
        `
  SELECT
    ${EXPENSE_COLUMN_NAMES.map((c) => `e.${c}`).join(', ')},
    ${crewNameSql('u')} as paid_by_name,
    u.deleted_at IS NOT NULL AS payer_deleted,
    creator.id AS live_creator,
    editor.id AS live_editor
  FROM
    crew_expenses e
    JOIN users u ON u.id = e.paid_by
    LEFT JOIN users creator ON creator.id = e.created_by
    AND creator.deleted_at IS NULL
    LEFT JOIN users editor ON editor.id = e.updated_by
    AND editor.deleted_at IS NULL
  WHERE
    e.crew_id = $1
  ORDER BY
    e.created_at DESC
`,
        [crewId],
      );
      return rows.map(({ payer_deleted, live_creator, live_editor, ...r }: any) => {
        if (payer_deleted) {
          r.paid_by = DELETED_USER_ID;
          r.paid_by_name = 'Deleted member';
          r.created_by &&= live_creator ?? DELETED_USER_ID;
          r.updated_by &&= live_editor ?? DELETED_USER_ID;
        }
        let splitWith = r.split_with || [];
        if (typeof r.split_with === 'string') {
          try {
            splitWith = JSON.parse(r.split_with);
          } catch {
            splitWith = [];
          }
        }
        return { ...r, split_with: splitWith, split_amounts: parseJson(r.split_amounts, null) };
      });
    },

    async getById(expenseId: string) {
      const { rows } = await pool.query(
        `
  SELECT
    ${EXPENSE_COLUMNS}
  FROM
    crew_expenses
  WHERE
    id = $1
`,
        [expenseId],
      );
      return rows[0] || null;
    },

    async delete(expenseId: string) {
      await pool.query('DELETE FROM crew_expenses WHERE id = $1', [expenseId]);
    },

    // Compute each member's net position in INTEGER CENTS. This is the
    // single source of truth for the ledger; getBalances (dollars) and
    // getBalancesCents (raw cents, for simplifyDebts) both derive from it.
    async computeBalanceCents(crewId: string): Promise<BalanceCents[]> {
      // Get all ACTUAL expenses for the crew. CRITICAL: planned (forecast/budget)
      // rows are excluded — they are not real money owed and must never corrupt
      // the who-owes-whom ledger (and therefore settle-up, which derives from it).
      // `planned IS NOT TRUE` also catches legacy NULLs as actual.
      // The two reads are independent, so they run in parallel.
      const [{ rows: expenses }, { rows: members }] = await Promise.all([
        pool.query(
          `
  SELECT
    ${EXPENSE_COLUMNS}
  FROM
    crew_expenses
  WHERE
    crew_id = $1
    AND planned IS NOT TRUE
`,
          [crewId],
        ),
        // Get all crew members
        pool.query(
          `
  SELECT
    cm.user_id,
    ${crewNameSql('u')} AS username
  FROM
    crew_members cm
    JOIN users u ON u.id = cm.user_id
    AND u.deleted_at IS NULL
  WHERE
    cm.crew_id = $1
`,
          [crewId],
        ),
      ]);

      // Work in integer cents to avoid float drift and guarantee a zero-sum
      // ledger. node-postgres returns NUMERIC as a JS string, which toCents coerces.
      const nets = memberNets(expenses.map(toLedgerRow), new Set(members.map((m: any) => m.user_id)));
      return members.map((m: any) => ({
        userId: m.user_id,
        username: m.username ?? m.user_id,
        balanceCents: nets.get(m.user_id) ?? 0,
      }));
    },

    // Dollars projection — the existing public contract (balance: number).
    async getBalances(crewId: string) {
      const cents = await this.computeBalanceCents(crewId);
      return cents.map((b) => ({
        userId: b.userId,
        username: b.username,
        balance: b.balanceCents / 100,
      }));
    },

    // Raw cents projection — feeds simplifyDebts for the settlement plan.
    async getBalancesCents(crewId: string): Promise<BalanceCents[]> {
      return this.computeBalanceCents(crewId);
    },
  };
}
