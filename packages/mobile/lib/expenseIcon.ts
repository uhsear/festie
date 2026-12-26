import type { SignName } from '@festie/shared/brand/signs';
import type { ExpenseIconKey } from '@festie/shared/constants';

// The sign of each expense category, the same drawing as on the web.
export const EXPENSE_SIGN: Record<ExpenseIconKey, SignName> = {
  utensils: 'utensils',
  beer: 'beer',
  car: 'car',
  bed: 'bed-double',
  ticket: 'ticket',
  wallet: 'wallet',
};
