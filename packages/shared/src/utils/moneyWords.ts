/** The words of a Money row and of the Money lead that web and mobile both show. Import it by its own path, like crewLead.ts. */
import { CREW_LEAD_COPY } from '../constants/crewLeadCopy';
import type { CrewExpense, CrewMember } from '../types';
import { FAILED_ROW_LABEL, rowSyncState } from './crewWrites';
import { paymentStatusLine } from './expenseSplit';

/** The second line of an expense or a payment that is saved on this device only. */
export const GOES_OUT_LINE = 'Goes out when you have a signal';

/** "You owe Sam $20.00" without its amount, for a row that draws the amount at its end. */
export function wordsBeforeAmount(sentence: string, amount: string): string {
  return sentence.endsWith(amount) ? sentence.slice(0, -amount.length).trimEnd() : sentence;
}

/**
 * Why the `waiting` lead of moneyLead() waits: a payment the server refused, one that is not sent, one that has not
 * arrived, else the payee still has to confirm. The first one that is true for any of the payments.
 */
export function waitingLeadLine(
  payments: CrewExpense[],
  failedClientIds: readonly string[],
  members: CrewMember[],
  selfUserId: string,
): { state: 'failed' | 'pending' | null; text: string } {
  const states = payments.map((p) => rowSyncState(p, failedClientIds));
  if (states.includes('failed')) return { state: 'failed', text: FAILED_ROW_LABEL };
  if (states.includes('pending')) return { state: 'pending', text: GOES_OUT_LINE };
  const disputed = payments.find((p) => p.disputed_at);
  const text = disputed ? paymentStatusLine(disputed, members, selfUserId) : null;
  return { state: null, text: text ?? CREW_LEAD_COPY.money.waiting };
}
