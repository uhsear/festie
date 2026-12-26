import { useState } from 'react';
import { Clock, Pencil, Trash2, Wallet } from 'lucide-react';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { formatAmount, rowSyncState } from '@festie/shared/utils';
import { GOES_OUT_LINE } from '@festie/shared/utils/moneyWords';
import type { EXPENSE_CATEGORIES } from '@festie/shared/constants';
import QuietFact from '../ui/QuietFact';
import Row from '../ui/Row';
import Sheet from '../ui/Sheet';
import { Amount } from './MoneyRow';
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
  /** When it was added: "22h ago". */
  addedLine?: string | null;
  /** Payee's answer on a payment row. */
  statusLine?: string | null;
  /** Not a payment and not a queued create. */
  canEdit?: boolean;
  onEdit?: (id: string) => void;
  /** Payer, adder or owner (payments: payer only), and not a queued create. */
  canRemove: boolean;
  onRemove: (id: string) => void;
  isRemoving: boolean;
  /** A create that the server has not answered: the row looks like the saved one but does not open yet. */
  saving?: boolean;
}

/** The act of a row: the short word is seen, and a screen reader hears which expense. */
const act = (word: string, spoken: string) => (
  <>
    <span aria-hidden="true">{word}</span>
    <span className="sr-only">{spoken}</span>
  </>
);

/**
 * One expense. With something to do, a tap opens the sheet with the facts and the acts. Without, the row itself says
 * everything.
 */
export default function ExpenseItem({ id, description, amount, category, optimistic, currency = 'USD', ...item }: ExpenseItemProps) {
  const [open, setOpen] = useState(false);
  const failedIds = useUIStore((s) => s.failedSync).map((f) => f.clientId);
  const state = rowSyncState({ id, _optimistic: optimistic }, failedIds);
  const { splitCount, shareLine, trailLine, statusLine, addedLine, canEdit, canRemove } = item;
  const kind = item.planned ? 'Planned' : `${item.paidByMe ? 'You' : item.paidByName || 'Someone'} paid`;
  const paid = splitCount > 0 ? `${kind}, split ${splitCount} ${splitCount === 1 ? 'way' : 'ways'}` : kind;
  const hasActs = canEdit || canRemove;
  const opens = hasActs && !item.saving;
  const lines = hasActs ?[shareLine ? `${kind}. ${shareLine}` : kind] : [paid, shareLine, trailLine, statusLine];
  const money = formatAmount(amount, currency);

  return (
    <li id={`expense-${id}`} data-flip data-removable={opens && canRemove ? '' : undefined}>
      <Row
        lead={<ExpenseIcon icon={category.icon} />}
        name={description}
        second={
          <>
            {[...lines, state === 'pending' && GOES_OUT_LINE].map(
              (line) =>
                line && (
                  <span key={line} className="block">
                    {line}
                  </span>
                ),
            )}
            {state === 'failed' && <SyncMarker item={{ id, _optimistic: optimistic }} />}
          </>
        }
        end={<Amount>{money}</Amount>}
        waiting={state === 'pending'}
        onPress={opens ? () => setOpen(true) : undefined}
      />
      {opens && (
        <Sheet open={open} onOpenChange={setOpen} title={description} description={paid}>
          <p className="type-display-lg tabular-nums text-text-primary [overflow-wrap:anywhere]">{money}</p>
          <div className="grid justify-items-start gap-1.5">
            {shareLine && <QuietFact sign={<Wallet />}>{shareLine}</QuietFact>}
            {addedLine && <QuietFact sign={<Clock />}>{addedLine}</QuietFact>}
            {trailLine && <QuietFact sign={<Pencil />}>{trailLine}</QuietFact>}
          </div>
          <div>
            {canEdit && (
              <Row
                lead={<Pencil className="size-5" />}
                name={act('Edit', `Edit expense: ${description}`)}
                onPress={() => {
                  setOpen(false);
                  item.onEdit?.(id);
                }}
              />
            )}
            {canRemove && (
              <Row
                lead={<Trash2 className="size-5" />}
                tone="danger"
                name={act('Remove', `Remove expense: ${description}`)}
                disabled={item.isRemoving}
                onPress={() => {
                  setOpen(false);
                  item.onRemove(id);
                }}
              />
            )}
          </div>
        </Sheet>
      )}
    </li>
  );
}
