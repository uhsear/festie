import type { CrewExpense, CrewMember } from '@festie/shared/types';
import { formatAmount } from '@festie/shared/utils';
import SectionLabel from '../features/SectionLabel';
import Button from '../ui/Button';
import MoneyRow from './MoneyRow';

interface PaymentsToConfirmProps {
  payments: CrewExpense[];
  members: CrewMember[];
  currency: string;
  nameOf: (userId: string) => string | undefined;
  busy: boolean;
  onAnswer: (answer: { id: string; received: boolean; payer: string }) => void;
}

/** Payments that somebody says they sent you. You answer whether the money came. */
export default function PaymentsToConfirm({ payments, members, currency, nameOf, busy, onAnswer }: PaymentsToConfirmProps) {
  return (
    <div data-flip>
      <SectionLabel className="mb-0">To confirm</SectionLabel>
      <ul>
        {payments.map((p) => {
          const payer = nameOf(p.paid_by) ?? p.paid_by_name ?? 'A crewmate';
          const amount = formatAmount(p.amount, currency);
          return (
            <li key={p.id}>
              <MoneyRow
                sentence={`${payer} says they paid you ${amount}`}
                amount={amount}
                member={members.find((m) => m.userId === p.paid_by)}
                name={payer}
              >
                <Button
                  variant="secondary"
                  aria-label={`I got paid: ${payer} paid you`}
                  onClick={() => onAnswer({ id: p.id, received: true, payer })}
                  disabled={busy}
                >
                  I got paid
                </Button>
                <Button
                  variant="quiet"
                  aria-label={`Not received from ${payer}`}
                  onClick={() => onAnswer({ id: p.id, received: false, payer })}
                  disabled={busy}
                >
                  Not received
                </Button>
              </MoneyRow>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
