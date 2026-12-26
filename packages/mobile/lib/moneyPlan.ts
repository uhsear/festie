import type { CrewExpenseBalance } from '@festie/shared/types';
import type { CrewSectionStatus } from '@festie/shared/stores';

/**
 * True once the settle-up plan of the crew was read, now or in an earlier start. The crew currency comes with it, and
 * the store says USD until then. A plan has a balance for every member, also a zero, so a saved one counts.
 */
export function hasMoneyPlan(status: CrewSectionStatus, balances: readonly CrewExpenseBalance[]): boolean {
  return status === 'loaded' || balances.length > 0;
}
