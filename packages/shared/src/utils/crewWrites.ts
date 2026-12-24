/**
 * Crew write honesty and undo — shared by web and mobile so both platforms say
 * the same true thing about a write (PRODUCT.md: "Never lose a write, and never
 * lie about one").
 *
 * A crew write ends in one of three user-visible states (the offline campaign's
 * no-silent-drops contract): sent (the server acknowledged it), queued (saved
 * on this device, replays on reconnect) or failed (in uiStore.failedSync, shown
 * in the PendingSyncSheet).
 */
import { meetingPointKind } from '../constants/copy';
import type {
  CreateCrewMeetingPointRequest,
  CrewMeetingPoint,
  CrewSettlement,
  UpdateCrewMeetingPointRequest,
} from '../types';
import { crewCopy } from './crewManage';
import { pluralize } from './format';
import { formatCents } from './money';
import { cashAppLink, payPalLink, venmoLink, type PaymentLink } from './paymentLinks';

export type WriteOutcome = 'sent' | 'queued';

/** Copy for a write that is saved locally but not yet acknowledged by the server. */
export const QUEUED_WRITE_MESSAGE = 'Saved on this device — will send when online';
/** Row marker for an optimistic (queued) entity. */
export const PENDING_ROW_LABEL = 'Not sent yet';

/**
 * api.ts returns a synthetic `{ ..., _optimistic: true }` result when it queued
 * the write instead of sending it. Anything else came back from the server.
 */
export function writeOutcomeOf(result: unknown): WriteOutcome {
  return result != null && typeof result === 'object' && (result as { _optimistic?: unknown })._optimistic === true
    ? 'queued'
    : 'sent';
}

/** Success copy only after a server ack; the queued copy otherwise. */
export function writeOutcomeMessage(outcome: WriteOutcome, sentMessage: string): string {
  return outcome === 'queued' ? QUEUED_WRITE_MESSAGE : sentMessage;
}

/** Row marker for a queued write that permanently failed (it sits in uiStore.failedSync). Same words on web and mobile. */
export const FAILED_ROW_LABEL = "Couldn't send. Review it in the banner above.";
/** Short screen-reader name for the failed row marker; the banner above carries the instruction. */
export const FAILED_ROW_SHORT_LABEL = "Couldn't send";

/** Words for the offline status row, with the queued count in the sentence (not a bare number). */
export function offlineBarText(pending: number): string {
  return pending > 0
    ? `Offline, ${pluralize(pending, 'change')} waiting. They send when you reconnect.`
    : 'Offline, showing your saved schedule. Changes sync when you reconnect.';
}

/** Words for the failed bar. While offline it keeps the offline state and the waiting count, so Retry is not misleading. */
export function failedBarText(failed: number, offline: boolean, pending: number): string {
  const base = `${pluralize(failed, 'change')} couldn't sync`;
  if (!offline) return base;
  return pending > 0 ? `${base}. You're offline, ${pending} waiting` : `${base}. You're offline`;
}

/** True while an entity is a local placeholder whose create has not reached the server. */
export function isPending(item: { _optimistic?: boolean } | null | undefined): boolean {
  return item?._optimistic === true;
}

/**
 * Sync marker for a list row. An optimistic row's id is the queue clientId, so
 * a failed replay is found by matching it against the failedSync clientIds.
 */
export function rowSyncState(
  item: { id: string; _optimistic?: boolean },
  failedClientIds: readonly string[],
): 'pending' | 'failed' | null {
  if (failedClientIds.includes(item.id)) return 'failed';
  return isPending(item) ? 'pending' : null;
}

// ── Meeting point edits ─────────────────────────────────────────────────────

/**
 * The fields of `next` that differ from the point the edit started on, so a save
 * never writes an old value over a crewmate's newer one. The meet time is left
 * out: each form has its own rule for when the user changed it.
 */
export function changedMeetingPointFields(
  point: CrewMeetingPoint,
  next: Omit<CreateCrewMeetingPointRequest, 'meetAt' | 'recursDaily'>,
): UpdateCrewMeetingPointRequest {
  const changed: UpdateCrewMeetingPointRequest = {};
  const stageReference = next.stageReference ?? null;
  const latitude = next.latitude ?? null;
  const longitude = next.longitude ?? null;
  if (next.label !== point.label) changed.label = next.label;
  if (next.location !== point.location) changed.location = next.location;
  // The form shows a legacy type as Meet-up, which is not a change.
  if (next.type !== meetingPointKind(point.type).type) changed.type = next.type;
  if (stageReference !== (point.stage_reference || null)) changed.stageReference = stageReference;
  // The server takes the coordinates only as a pair.
  if (latitude !== (point.latitude ?? null) || longitude !== (point.longitude ?? null)) {
    changed.latitude = latitude;
    changed.longitude = longitude;
  }
  return changed;
}

/** The row with an edit applied. Only the keys the request holds change; the server's own fields keep their old values. */
export function mergeMeetingPointEdit(point: CrewMeetingPoint, edit: UpdateCrewMeetingPointRequest): CrewMeetingPoint {
  return {
    ...point,
    ...(edit.label !== undefined ? { label: edit.label } : {}),
    ...(edit.location !== undefined ? { location: edit.location } : {}),
    ...(edit.type !== undefined ? { type: edit.type } : {}),
    ...(edit.meetAt !== undefined ? { meet_at: edit.meetAt } : {}),
    ...(edit.stageReference !== undefined ? { stage_reference: edit.stageReference } : {}),
    ...(edit.latitude !== undefined ? { latitude: edit.latitude } : {}),
    ...(edit.longitude !== undefined ? { longitude: edit.longitude } : {}),
    ...(edit.recursDaily !== undefined ? { recurs_daily: edit.recursDaily } : {}),
  };
}

// ── Destructive crew actions ────────────────────────────────────────────────

/** Confirm copy for deleting a crew. Matches the ON DELETE CASCADE set in migrations. */
export function deleteCrewConfirmMessage(crewName: string, memberCount: number): string {
  // A sole owner also gets here from Leave crew, so the sentence says why leaving deletes it.
  const ask =
    memberCount === 1
      ? `Delete "${crewName}"? You're the only member, so leaving deletes the crew.`
      : `Delete "${crewName}" for all ${memberCount} members?`;
  return `${ask} Its meeting points, polls, packing list, rides, expenses and activity are deleted too. This can't be undone.`;
}

/** Confirm copy for leaving a crew. */
export function leaveCrewConfirmMessage(crewName: string): string {
  return `Leave "${crewName}"? You lose access to its meeting points, polls and expenses. ${crewCopy.keepsPicks} To rejoin you need a new invite code.`;
}

/** Confirm copy for an owner removing a member. */
export function removeMemberConfirmMessage(memberName: string, crewName: string): string {
  return `Remove ${memberName} from "${crewName}"? They lose access to the crew's plans and expenses until they rejoin with an invite code.`;
}

const FORGIVE_VERB = { leave: 'Leaving', remove: 'Removing', delete: 'Deleting the crew' } as const;

/**
 * Plain-words line for the leave, remove and delete confirms. Built from the
 * server's net balances (settle-up payments already netted in), because a
 * departing member's net balance is what the ledger drops. `name` is null when
 * the leaver is the viewer. Delete clears every member's balance, so it states
 * the crew-wide total owed. Empty when nothing is outstanding.
 */
export function exitBalanceNotice({
  balances,
  userId,
  name,
  action,
  currency = 'USD',
}: {
  balances: ReadonlyArray<{ userId: string; balance: number }>;
  userId: string;
  name: string | null;
  action: keyof typeof FORGIVE_VERB;
  currency?: string;
}): string {
  if (action === 'delete') {
    const totalCents = balances.reduce((sum, b) => sum + Math.max(0, Math.round(b.balance * 100)), 0);
    if (totalCents <= 0) return '';
    return `The crew has ${formatCents(totalCents, currency)} unsettled. ${FORGIVE_VERB.delete} clears every member's balance.`;
  }
  const cents = Math.round((balances.find((b) => b.userId === userId)?.balance ?? 0) * 100);
  if (cents === 0) return '';
  const self = name === null;
  const amount = formatCents(Math.abs(cents), currency);
  const facts =
    cents < 0
      ? `${self ? 'You still owe' : `${name} still owes`} ${amount}`
      : `${self ? 'You are' : `${name} is`} still owed ${amount}`;
  return `${facts}. ${FORGIVE_VERB[action]} forgives this, and the crew's balances change.`;
}

// ── Undoable delete ─────────────────────────────────────────────────────────

/**
 * How long a delete stays undoable before the API call is made. Long enough for a keyboard or
 * screen-reader user to reach the Undo control (WCAG 2.2.1); the pending delete waits the same time.
 */
export const UNDO_WINDOW_MS = 15_000;

interface UndoableAction {
  /** Cancel the pending commit. Returns false if it already ran. */
  undo: () => boolean;
  /** Run the commit now (e.g. on unmount) instead of waiting for the timer. */
  flush: () => void;
}

/**
 * Defer `commit` by `delayMs` so the user can undo. The API call is never made
 * when the user undoes in time, and is made exactly once otherwise.
 */
export function scheduleUndoable(commit: () => void, delayMs: number = UNDO_WINDOW_MS): UndoableAction {
  let done = false;
  const run = () => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    commit();
  };
  const timer = setTimeout(run, delayMs);
  return {
    undo: () => {
      if (done) return false;
      done = true;
      clearTimeout(timer);
      return true;
    },
    flush: run,
  };
}

// ── Settle up: pay first, record second ─────────────────────────────────────

interface PayOption {
  label: 'Venmo' | 'Cash App' | 'PayPal';
  link: PaymentLink;
}

/** The payee's payment links for a settlement, in display order. */
export function payOptionsFor(s: CrewSettlement, currency = 'USD'): PayOption[] {
  const options: PayOption[] = [];
  // Venmo and Cash App only move US dollars.
  if (currency === 'USD') {
    const venmo = venmoLink({ handle: s.payeeHandles.venmo, amountCents: s.amountCents, note: 'Festie settle-up' });
    if (venmo) options.push({ label: 'Venmo', link: venmo });
    const cashapp = cashAppLink({ handle: s.payeeHandles.cashapp, amountCents: s.amountCents });
    if (cashapp) options.push({ label: 'Cash App', link: cashapp });
  }
  const paypal = payPalLink({ handle: s.payeeHandles.paypal, amountCents: s.amountCents, currency });
  if (paypal) options.push({ label: 'PayPal', link: paypal });
  return options;
}

/** Confirmation copy shown before a settlement is recorded. */
export function confirmPaidMessage(s: CrewSettlement, formattedAmount: string): string {
  return `Did you pay ${s.toName} ${formattedAmount}? This records the payment for the whole crew. Only confirm once the money has gone through.`;
}

/** Toast after the payee answers whether a payment arrived. */
export function paymentReceiptMessage(payer: string, received: boolean): string {
  return received ? `Thanks. ${payer} can see you got it.` : `${payer} has been told it hasn't arrived.`;
}

/** Confirm copy for removing an expense. */
export function removeExpenseConfirmMessage(description: string, formattedAmount: string): string {
  return `Remove "${description}" (${formattedAmount})? Everyone's balance is recalculated without it.`;
}

/** Confirm copy for undoing a recorded payment. `payment` is the describePayment sentence. */
export function undoPaymentConfirmMessage(payment: string): string {
  return `${payment}. Undo it only if it was recorded by mistake. Balances go back to what they were before.`;
}

interface SettleUpFlow {
  options: PayOption[];
  /** Record the settlement. Call only after the user confirms they paid. */
  confirmPaid: () => Promise<WriteOutcome>;
}

/**
 * Settle-up is two steps: show the payee's payment links, then record the
 * settlement only when the user confirms they paid. Building the flow (and
 * opening any link) never records anything.
 */
export function createSettleUpFlow(
  s: CrewSettlement,
  record: (request: { toUserId: string; amount: number }) => Promise<WriteOutcome>,
  currency = 'USD',
): SettleUpFlow {
  return {
    options: payOptionsFor(s, currency),
    confirmPaid: () => record({ toUserId: s.toUserId, amount: s.amount }),
  };
}
