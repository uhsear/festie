/**
 * The "Split between" part of the expense form, shared by the web ExpenseForm and
 * mobile CrewExpenses. Each step takes the draft and returns the next one, so a
 * form can hold it in one `useState` and reset, load or restore it in one call.
 */
import type { CrewExpense } from '../types';
import { attendingDayCount, hasDayAnswers, type CrewDaysIndex } from './crewDays';
import { evenShares, sharesByDays, sharesError } from './expenseSplit';
import { centsToInputText, toCents } from './money';

interface SplitDraft {
  splitWith: string[];
  uneven: boolean;
  /** Text of each person's amount input, by user id. Read only while `uneven`. */
  shareText: Record<string, string>;
  /** User ids that "By days attending" took out of the split. */
  removed: string[];
}

type Share = { userId: string; cents: number };

const shareTextOf = (shares: Share[]): Record<string, string> =>
  Object.fromEntries(shares.map((s) => [s.userId, centsToInputText(s.cents)]));

/** The split of a new expense (everyone, evenly), or the one stored on `expense`. */
export function splitDraft(
  memberIds: string[],
  expense?: Pick<CrewExpense, 'split_with' | 'split_amounts'>,
): SplitDraft {
  const stored = Object.entries(expense?.split_amounts ?? {});
  return {
    // Former members cannot be picked or removed in the form and the server rejects them, so drop them here.
    splitWith: expense ? expense.split_with.filter((id) => memberIds.includes(id)) : memberIds,
    uneven: stored.length > 0,
    shareText: shareTextOf(stored.map(([userId, cents]) => ({ userId, cents }))),
    removed: [],
  };
}

/**
 * The payer an edit form starts on. Null when they left the crew: the update must then omit `paidBy`,
 * because the server keeps the stored payer only when none is sent, and rejects a former member.
 */
export function storedPayer(memberIds: string[], expense: Pick<CrewExpense, 'paid_by'>): string | null {
  return memberIds.includes(expense.paid_by) ? expense.paid_by : null;
}

/** Names a payer who left the crew. Null while the payer is a member. */
export function formerPayerLabel(
  memberIds: string[],
  expense: Pick<CrewExpense, 'paid_by' | 'paid_by_name'>,
): string | null {
  if (storedPayer(memberIds, expense)) return null;
  return `${expense.paid_by_name || 'A former member'} (left the crew)`;
}

export function toggleSplitMember(draft: SplitDraft, userId: string): SplitDraft {
  const { splitWith } = draft;
  return {
    ...draft,
    splitWith: splitWith.includes(userId) ? splitWith.filter((id) => id !== userId) : [...splitWith, userId],
  };
}

/** Switch to typed amounts, starting from the even shares. */
export function startUneven(draft: SplitDraft, totalCents: number): SplitDraft {
  return { ...draft, uneven: true, shareText: shareTextOf(evenShares(totalCents, draft.splitWith)) };
}

export function splitEvenly(draft: SplitDraft): SplitDraft {
  return { ...draft, uneven: false, removed: [] };
}

/** Refill the amounts by days attended. Unchanged when nobody in the split attends any day. */
export function splitByDays(
  draft: SplitDraft,
  totalCents: number,
  daysIndex: CrewDaysIndex,
  dayCount: number,
): SplitDraft {
  const { shares, removed } = sharesByDays(totalCents, draft.splitWith, (id) =>
    attendingDayCount(daysIndex, id, dayCount),
  );
  if (shares.length === 0) return draft;
  return { ...draft, splitWith: shares.map((s) => s.userId), shareText: shareTextOf(shares), removed };
}

/** Whether to offer "By days attending". */
export function canSplitByDays(
  draft: SplitDraft,
  totalCents: number,
  daysIndex: CrewDaysIndex,
  dayCount: number,
): boolean {
  return draft.uneven && totalCents > 0 && dayCount > 0 && hasDayAnswers(daysIndex, draft.splitWith);
}

/** The typed shares in cents, their sum, and why they cannot be saved (null for an even split or no amount yet). */
export function checkSplit(
  draft: SplitDraft,
  totalCents: number,
  currency = 'USD',
): { shares: Share[]; assigned: number; error: string | null } {
  const shares = draft.splitWith.map((userId) => ({ userId, cents: toCents(draft.shareText[userId] ?? '') }));
  return {
    shares,
    assigned: shares.reduce((sum, s) => sum + s.cents, 0),
    error: draft.uneven && totalCents > 0 ? sharesError(totalCents, shares, currency) : null,
  };
}
