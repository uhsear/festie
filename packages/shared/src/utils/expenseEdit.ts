import type { CrewExpense, UpdateCrewExpenseRequest } from '../types';
import { splitDraft } from './expenseSplitDraft';
import { toCents } from './money';

/** Whether the form still holds the amount, the people and the shares it opened with. */
function keepsSplit(memberIds: string[], opened: CrewExpense, request: UpdateCrewExpenseRequest): boolean {
  const stored = opened.split_amounts ?? {};
  const shares = request.shares ?? [];
  // The form takes people who left the crew out of a plan (see splitDraft). The user did not do that.
  const droppedByForm = (id: string) => !!opened.planned && !memberIds.includes(id);
  return (
    toCents(request.amount) === toCents(opened.amount) &&
    request.splitWith.every((id) => opened.split_with.includes(id)) &&
    opened.split_with.every((id) => request.splitWith.includes(id) || droppedByForm(id)) &&
    shares.length === Object.keys(stored).length &&
    shares.every((s) => stored[s.userId] === s.cents)
  );
}

/** The amount, people and shares of a stored row, as the edit form would send them. */
function splitOf(memberIds: string[], row: CrewExpense) {
  const shares = Object.entries(row.split_amounts ?? {}).map(([userId, cents]) => ({ userId, cents }));
  return {
    amount: Number(row.amount),
    // Shares must list the same people as the split, so an uneven row keeps them all.
    splitWith: shares.length > 0 ? row.split_with : splitDraft(memberIds, row).splitWith,
    ...(shares.length > 0 ? { shares } : {}),
  };
}

/**
 * The update to send for an expense form that may have been open while another member saved the same row.
 * The server replaces every field, so each field the user left alone comes from `current`, the row in the
 * live list, and not from `opened`, the row the form started on. The amount, the people and the shares move
 * as one group, because the server rejects shares that do not match the other two.
 */
export function mergeExpenseEdit(
  memberIds: string[],
  opened: CrewExpense,
  current: CrewExpense | undefined,
  request: UpdateCrewExpenseRequest,
): UpdateCrewExpenseRequest {
  // Removed meanwhile: the server answers 404.
  if (!current) return request;
  const { description, category, planned, paidBy, ...split } = request;
  return {
    ...(keepsSplit(memberIds, opened, request) ? splitOf(memberIds, current) : split),
    description: description === opened.description.trim() ? current.description : description,
    category: category === opened.category ? current.category : category,
    planned: !!planned === !!opened.planned ? !!current.planned : planned,
    // The server keeps the stored payer when none is sent, and checks who may change it when one is.
    ...(paidBy && paidBy !== opened.paid_by ? { paidBy } : {}),
  };
}
