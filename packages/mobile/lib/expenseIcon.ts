import type { Ionicons } from '@expo/vector-icons';
import type { SignName } from '@festie/shared/brand/signs';
import type { ExpenseIconKey } from '@festie/shared/constants';

/** The sign of each expense category, the six that the web draws (lib/expenseIcon.tsx). */
export const EXPENSE_SIGN: Record<ExpenseIconKey, SignName> = {
  utensils: 'utensils',
  beer: 'beer',
  car: 'car',
  bed: 'bed-double',
  ticket: 'ticket',
  wallet: 'wallet',
};

// The old drawings, for the screens that still use Ionicons. Use EXPENSE_SIGN in new code.
export const EXPENSE_IONICON: Record<ExpenseIconKey, keyof typeof Ionicons.glyphMap> = {
  utensils: 'restaurant',
  beer: 'beer',
  car: 'car',
  bed: 'bed',
  ticket: 'ticket',
  wallet: 'wallet',
};
