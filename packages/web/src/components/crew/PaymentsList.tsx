import { useUIStore } from '@festie/shared/stores/uiStore';
import type { CrewExpense, CrewMember } from '@festie/shared/types';
import { describePayment, formatAmount, paymentStatusLine, rowSyncState } from '@festie/shared/utils';
import { GOES_OUT_LINE } from '@festie/shared/utils/moneyWords';
import Button from '../ui/Button';
import SectionLabel from '../features/SectionLabel';
import MoneyRow from './MoneyRow';
import SyncMarker from './SyncMarker';

interface PaymentsListProps {
  payments: CrewExpense[];
  members: CrewMember[];
  currentUserId: string;
  currency: string;
  nameOf: (userId: string) => string | undefined;
  undoPending: boolean;
  onUndo: (payment: CrewExpense) => void;
  readOnly?: boolean;
}

/** The settle-up payments. They are not part of what the crew has spent. */
export default function PaymentsList({ payments, ...list }: PaymentsListProps) {
  return (
    <div>
      <SectionLabel className="mb-0">Paid already</SectionLabel>
      <ul>
        {payments.map((p) => (
          <li key={p.id}>
            <PaymentRow payment={p} {...list} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function PaymentRow({
  payment: p,
  members,
  currentUserId,
  currency,
  nameOf,
  undoPending,
  onUndo,
  readOnly = false,
}: Omit<PaymentsListProps, 'payments'> & { payment: CrewExpense }) {
  const failedIds = useUIStore((s) => s.failedSync).map((f) => f.clientId);
  const state = rowSyncState(p, failedIds);
  const sentence = describePayment(p, currentUserId, nameOf, currency);
  const second = {
    failed: <SyncMarker item={p} />,
    pending: GOES_OUT_LINE,
    sent: paymentStatusLine(p, members, currentUserId),
  }[state ?? 'sent'];
  return (
    <MoneyRow
      sentence={sentence}
      amount={formatAmount(p.amount, currency)}
      member={members.find((m) => m.userId === p.paid_by)}
      name={nameOf(p.paid_by) ?? p.paid_by_name ?? 'A crewmate'}
      second={second}
      waiting={state === 'pending'}
    >
      {!readOnly && p.paid_by === currentUserId && !p._optimistic && (
        <Button id={`undo-payment-${p.id}`} variant="quiet" onClick={() => onUndo(p)} aria-label={`Undo payment: ${sentence}`} disabled={undoPending}>
          Undo payment
        </Button>
      )}
    </MoneyRow>
  );
}
