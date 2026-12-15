import React from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import { formatAmount } from '@festie/shared/utils';
import type { EXPENSE_CATEGORIES } from '@festie/shared/constants';
import IconButton from '../ui/IconButton';
import SyncMarker from './SyncMarker';
import { ExpenseIcon } from '../../lib/expenseIcon';

type CategoryDef = (typeof EXPENSE_CATEGORIES)[number];

export interface ExpenseItemProps {
  id: string;
  index: number;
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
  /** "Your share $12.40", "Not in your split" or "Not counted: the payer left the crew". */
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
  index,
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
    <li
      className="stagger-item p-3 rounded-xl bg-bg-card border border-glass-border flex items-start gap-3 motion-reduce:!animate-none"
      style={{ '--i': index } as React.CSSProperties}
    >
      <span className="text-text-secondary leading-none mt-0.5">
        <ExpenseIcon icon={category.icon} />
      </span>
      <div className="flex-1 min-w-0">
        <div className="flex items-baseline gap-2">
          <div className="min-w-0 flex-1 font-semibold text-text-primary break-words">{description}</div>
          <span className="shrink-0 font-semibold tabular-nums text-text-primary">{formatAmount(amount, currency)}</span>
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
          label={`Remove expense: ${description}`}
          variant="danger"
          icon={<Trash2 className="w-4 h-4" />}
          onClick={() => onRemove(id)}
          disabled={isRemoving}
        />
      )}
    </li>
  );
}
