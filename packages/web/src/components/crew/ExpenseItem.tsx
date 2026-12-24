import { Pencil, Trash2 } from 'lucide-react';
import { formatAmount } from '@festie/shared/utils';
import type { EXPENSE_CATEGORIES } from '@festie/shared/constants';
import IconButton from '../ui/IconButton';
import SyncMarker from './SyncMarker';
import { ExpenseIcon } from '../../lib/expenseIcon';

type CategoryDef = (typeof EXPENSE_CATEGORIES)[number];

export interface ExpenseItemProps {
  id: string;
  description: string;
  amount: string | number;
  paidByName: string;
  paidByMe: boolean;
  splitCount: number;
  category: CategoryDef;
  /** Planned/budget row — forecast only, excluded from settle-up. */
  planned?: boolean;
  /** Offline-queued create: not on the server yet (id is the queue clientId). */
  optimistic?: boolean;
  currency?: string;
  /** "Your share $12.40" or "Not in your split". */
  shareLine?: string | null;
  /** "Added by Alex · Edited by Sam 2h ago". */
  trailLine?: string | null;
  /** Payee's answer on a payment row. */
  statusLine?: string | null;
  /** Not a payment and not a queued create. */
  canEdit?: boolean;
  onEdit?: (id: string) => void;
  /** Payer, adder or owner (payments: payer only), and not a queued create. */
  canRemove: boolean;
  onRemove: (id: string) => void;
  isRemoving: boolean;
}

export default function ExpenseItem({
  id,
  description,
  amount,
  paidByName,
  paidByMe,
  splitCount,
  category,
  planned,
  optimistic,
  currency = 'USD',
  shareLine,
  trailLine,
  statusLine,
  canEdit,
  onEdit,
  canRemove,
  onRemove,
  isRemoving,
}: ExpenseItemProps) {
  return (
    <li data-flip className="p-3 rounded-xl bg-bg-card border border-glass-border flex flex-wrap items-start gap-x-3">
      <span className="text-text-secondary leading-none mt-0.5">
        <ExpenseIcon icon={category.icon} />
      </span>
      {/* The rem minimums send the buttons, then the amount, to their own row before the description gets too narrow. */}
      <div className="flex-1 min-w-[min(12rem,calc(100%-3rem))] [overflow-wrap:anywhere]">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <div className="min-w-[min(100%,6rem)] flex-1 font-semibold text-text-primary break-words">{description}</div>
          <span className="ml-auto shrink-0 font-semibold tabular-nums text-text-primary">{formatAmount(amount, currency)}</span>
        </div>
        <div className="text-xs text-text-secondary">
          {planned && (
            <span className="mr-1 px-1.5 py-0.5 rounded-full type-micro bg-accent-aqua/15 text-accent-aqua border border-accent-aqua/40">
              Planned
            </span>
          )}
          {!planned && `${paidByMe ? 'You' : paidByName || 'Someone'} paid`}
          {splitCount > 0 && `${planned ? '' : ' · '}split ${splitCount} ${splitCount === 1 ? 'way' : 'ways'}`}
        </div>
        {[shareLine, trailLine, statusLine].map(
          (line) =>
            line && (
              <div key={line} className="text-xs text-text-secondary">
                {line}
              </div>
            ),
        )}
        <SyncMarker item={{ id, _optimistic: optimistic }} />
      </div>
      {(canEdit || canRemove) && (
        <div className="flex gap-1 ml-auto">
          {canEdit && (
            <IconButton
              id={`edit-expense-${id}`}
              label={`Edit expense: ${description}`}
              icon={<Pencil className="w-4 h-4" />}
              onClick={() => onEdit?.(id)}
            />
          )}
          {canRemove && (
            <IconButton
              id={`remove-expense-${id}`}
              label={`Remove expense: ${description}`}
              variant="danger"
              icon={<Trash2 className="w-4 h-4" />}
              onClick={() => onRemove(id)}
              disabled={isRemoving}
            />
          )}
        </div>
      )}
    </li>
  );
}
