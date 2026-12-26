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

/** The members' balances, and the open balance of each person who left (same sign rule; never zero). */
export interface CrewLedger {
  balances: BalanceCents[];
  left: { userId: string; balanceCents: number }[];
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
  payer: string;
  createdAt: number;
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
  // A hard delete replaces paid_by with the placeholder, and created_by still names the payer: only the payer can
  // record a settlement, and on other rows a creator whose account is gone too is the best evidence there is.
  const payerIsCreator =
    exp.paid_by === DELETED_USER_ID && exp.created_by && (exp.category === 'settlement' || exp.creator_gone);
  return {
    payer: payerIsCreator ? exp.created_by : exp.paid_by,
    createdAt: new Date(exp.created_at).getTime(),
    amountCents,
    splitWith: hasMap || named.length > 0 ? named : null,
    // A map that does not add up falls back to the equal split over its keys,
    // so bad data can never leave the ledger non-zero-sum.
    splitAmounts: hasMap && valid ? map : null,
  };
}

/**
 * What each person in `present` owes for one expense, in integer cents. The shares of
 * split members who are not present are pooled and spread evenly over those who are.
 *
 * packages/shared/src/utils/expenseSplit.ts (expenseShareCents) mirrors this rule for the current
 * members; tests/stores-expenses.test.ts and expenseSplit.test.ts share fixtures.
 */
function owedShares({ amountCents, splitWith, splitAmounts }: LedgerRow, present: Set<string>): Map<string, number> {
  const staying = (splitWith ?? [...present]).filter((id) => present.has(id));
  const own = staying.map((id): [string, number] => [id, splitAmounts?.[id] ?? 0]);
  const pool = evenShares(amountCents - own.reduce((sum, [, share]) => sum + share, 0), staying);
  const shares = new Map<string, number>();
  own.forEach(([id, share], i) => shares.set(id, (shares.get(id) ?? 0) + share + pool[i]![1]));
  return shares;
}

/** Splits `total` in proportion to the weights. Whole cents that add up; a total equal to the sum gives the weights. */
function allocate(total: number, weights: Map<string, number>): Map<string, number> {
  const sum = [...weights.values()].reduce((s, w) => s + w, 0);
  let seen = 0;
  let given = 0;
  return new Map(
    [...weights].map(([id, weight]) => {
      seen += weight;
      const part = Math.round(total * (seen / sum)) - given;
      given += part;
      return [id, part];
    }),
  );
}

/** Who owes whom, in cents. Each entry is stored for both sides with opposite signs, so the balances always sum to zero. */
function createDebtBook() {
  const book = new Map<string, Map<string, number>>();
  const add = (from: string, to: string, cents: number) => {
    const debts = book.get(from) ?? new Map<string, number>();
    book.set(from, debts.set(to, (debts.get(to) ?? 0) + cents));
  };
  return {
    owe(from: string, to: string, cents: number) {
      if (from === to) return;
      add(from, to, cents);
      add(to, from, -cents);
    },
    balanceOf: (id: string) => [...(book.get(id)?.values() ?? [])].reduce((sum, cents) => sum - cents, 0),
    /** Removes a person. Returns whom they owed and who owed them. */
    close(id: string) {
      const entries = [...(book.get(id) ?? [])];
      book.delete(id);
      for (const [other] of entries) book.get(other)!.delete(id);
      return {
        debts: new Map(entries.filter(([, cents]) => cents > 0)),
        credits: new Map(entries.filter(([, cents]) => cents < 0).map(([other, cents]) => [other, -cents])),
      };
    },
  };
}

/** How the shares of `leaver` in these rows fall on the people who stay. The payer takes a share nobody else is left for. */
function takeOver(rows: LedgerRow[], leaver: string, staying: Set<string>): Map<string, number> {
  const takers = new Map<string, number>();
  for (const row of rows) {
    const before = owedShares(row, new Set([...staying, leaver]));
    const share = before.get(leaver);
    if (!share) continue;
    const after = owedShares(row, staying);
    if (after.size === 0 && staying.has(row.payer)) after.set(row.payer, share);
    for (const [id, cents] of after) takers.set(id, (takers.get(id) ?? 0) + cents - (before.get(id) ?? 0));
  }
  return takers;
}

/**
 * When each person the rows name, but who is no longer a member, left. A purged account has no recorded time
 * any more: the last row that names a person proves they were still there then.
 */
function leaveTimes(rows: LedgerRow[], members: Set<string>, leftAt: Map<string, number>): Map<string, number> {
  const goneAt = new Map<string, number>();
  for (const { payer, splitWith, createdAt } of rows) {
    for (const id of [payer, ...(splitWith ?? [])]) {
      if (!members.has(id)) goneAt.set(id, Math.max(goneAt.get(id) ?? leftAt.get(id) ?? createdAt, createdAt));
    }
  }
  return goneAt;
}

/**
 * Balances of the current members, and what each person who left still owed or was owed.
 *
 * Everyone the rows name takes part first, so every payment counts. Then the people who left go, in the order they left:
 * what they owe and what they are owed is set off, and only the open rest is forgiven. So leaving moves the others by
 * exactly the balance the leaver had, and a leaver who was square moves nobody. A rest the leaver owed falls on the
 * people who shared the cost, as if the leaver had not been in the split. A rest owed to the leaver is no longer owed.
 */
function settleLedger(rows: LedgerRow[], members: Set<string>, leftAt: Map<string, number>) {
  const goneAt = leaveTimes(rows, members, leftAt);
  const leavers = [...goneAt.keys()].sort((a, b) => goneAt.get(a)! - goneAt.get(b)!);

  const { owe, balanceOf, close } = createDebtBook();
  for (const row of rows) {
    // A row for the whole crew names nobody, so it counts the leavers who were still there.
    const present = new Set([...members, ...leavers.filter((id) => row.splitWith || goneAt.get(id)! >= row.createdAt)]);
    for (const [id, share] of owedShares(row, present)) owe(id, row.payer, share);
  }

  const left: CrewLedger['left'] = [];
  const staying = new Set([...members, ...leavers]);
  for (const leaver of leavers) {
    const open = balanceOf(leaver);
    if (open !== 0) left.push({ userId: leaver, balanceCents: open });
    staying.delete(leaver);
    const { debts, credits } = close(leaver);
    const unpaid = allocate(Math.max(-open, 0), debts);
    const dropped = allocate(Math.max(open, 0), credits);

    // Set off: whoever owed the leaver now owes the people the leaver owed. Both sides hold the same total here.
    const debtors = [...credits].map(([id, cents]) => ({ id, cents: cents - dropped.get(id)! }));
    for (const [creditor, debt] of debts) {
      let rest = debt - unpaid.get(creditor)!;
      for (const debtor of debtors) {
        const part = Math.min(rest, debtor.cents);
        owe(debtor.id, creditor, part);
        rest -= part;
        debtor.cents -= part;
      }
    }

    for (const [creditor, cents] of unpaid) {
      const shared = takeOver(rows.filter((row) => row.payer === creditor), leaver, staying);
      // A debt that came from a set-off has no row of its own, so every cost the leaver shared counts.
      const takers = shared.size > 0 ? shared : takeOver(rows, leaver, staying);
      for (const [id, part] of allocate(cents, takers)) owe(id, creditor, part);
    }
  }
  return { balanceOf, left };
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

    // Compute each member's net position in INTEGER CENTS, and what each person
    // who left still owed or was owed (see settleLedger). This is the single
    // source of truth for the ledger; every balance below derives from it.
    async computeLedger(crewId: string): Promise<CrewLedger> {
      // Get all ACTUAL expenses for the crew. CRITICAL: planned (forecast/budget)
      // rows are excluded — they are not real money owed and must never corrupt
      // the who-owes-whom ledger (and therefore settle-up, which derives from it).
      // `planned IS NOT TRUE` also catches legacy NULLs as actual.
      // The two reads are independent, so they run in parallel.
      const [{ rows: expenses }, { rows: people }] = await Promise.all([
        pool.query(
          `
  SELECT
    ${EXPENSE_COLUMNS},
    NOT EXISTS (
      SELECT
        1
      FROM
        users u
      WHERE
        u.id = crew_expenses.created_by
    ) AS creator_gone
  FROM
    crew_expenses
  WHERE
    crew_id = $1
    AND planned IS NOT TRUE
  ORDER BY
    created_at,
    id
`,
          [crewId],
        ),
        // Get all crew members, then the people who left with the time they left.
        // A deleted account keeps its crew_members row until it is purged.
        pool.query(
          `
  SELECT
    cm.user_id,
    ${crewNameSql('u')} AS username,
    u.deleted_at AS left_at
  FROM
    crew_members cm
    JOIN users u ON u.id = cm.user_id
  WHERE
    cm.crew_id = $1
  UNION ALL
  SELECT
    a.user_id,
    NULL,
    MAX(a.created_at)
  FROM
    crew_activity a
  WHERE
    a.crew_id = $1
    AND a.type IN ('member-left', 'member-kicked')
    AND NOT EXISTS (
      SELECT
        1
      FROM
        crew_members cm
      WHERE
        cm.crew_id = a.crew_id
        AND cm.user_id = a.user_id
    )
  GROUP BY
    a.user_id
`,
          [crewId],
        ),
      ]);

      // Work in integer cents to avoid float drift and guarantee a zero-sum
      // ledger. node-postgres returns NUMERIC as a JS string, which toCents coerces.
      const members = people.filter((p: any) => !p.left_at);
      const { balanceOf, left } = settleLedger(
        expenses.map(toLedgerRow),
        new Set(members.map((m: any) => m.user_id)),
        new Map(people.filter((p: any) => p.left_at).map((p: any) => [p.user_id, new Date(p.left_at).getTime()])),
      );
      const balances = members.map((m: any) => ({
        userId: m.user_id,
        username: m.username ?? m.user_id,
        balanceCents: balanceOf(m.user_id),
      }));
      return { balances, left };
    },

    async computeBalanceCents(crewId: string): Promise<BalanceCents[]> {
      return (await this.computeLedger(crewId)).balances;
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
