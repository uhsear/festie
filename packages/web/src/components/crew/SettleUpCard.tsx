import type { CrewExpense, CrewMember, CrewSettlement } from '@festie/shared/types';
import {
  balanceSentence,
  formatAmount,
  formatCents,
  isPaymentWaiting,
  payOptionsFor,
  paymentWaitingNote,
  settlementSentence,
} from '@festie/shared/utils';
import { Bell } from 'lucide-react';
import Button, { buttonClasses } from '../ui/Button';
import SegmentedTablist from '@/components/ui/SegmentedTablist';
import SectionLabel from '../features/SectionLabel';
import { noPayLinkLine, payLinkLabel } from './MoneyLead';
import MoneyRow from './MoneyRow';

export interface Balance {
  userId: string;
  username: string;
  balance: number;
}

export type SettleView = 'fewest' | 'everyone';

const SETTLE_VIEWS = [
  { value: 'fewest', label: 'Fewest payments' },
  {
    value: 'everyone',
    label: (
      <>
        <span aria-hidden="true">Everyone</span>
        <span className="sr-only">Everyone's balance</span>
      </>
    ),
  },
] as const;

interface SettleUpCardProps {
  members?: CrewMember[];
  myPayments: CrewSettlement[];
  myReceipts: CrewSettlement[];
  nonZeroBalances: Balance[];
  settleView: SettleView;
  onSettleViewChange: (view: SettleView) => void;
  currentUserId: string;
  currency: string;
  settlePending: boolean;
  /** Payments saved on this device but not sent; each one turns off "I've paid" for its recipient. */
  waitingPayments?: CrewExpense[];
  /** The person whose pay buttons stand in the lead, so their row has none. */
  leadPayeeId?: string;
  remindPending: boolean;
  /** Members already reminded this session; the server allows one reminder per person per day. */
  remindedUserIds?: ReadonlySet<string>;
  onPay: (settlement: CrewSettlement) => void;
  onRemind: (userId: string, name: string) => void;
  /** Archived festival: no buttons. */
  readOnly?: boolean;
}

type RowProps = SettleUpCardProps & { settlement: CrewSettlement };

/** You owe them. Step 1: the payee's pay links. Step 2, "I've paid", records the settlement after a confirm. */
function PayRow({ settlement: s, members = [], currentUserId, currency, ...card }: RowProps) {
  const options = payOptionsFor(s, currency);
  const waiting = isPaymentWaiting(card.waitingPayments ?? [], currentUserId, s.toUserId);
  const buttons = !card.readOnly && s.toUserId !== card.leadPayeeId;
  const why = waiting ? paymentWaitingNote(s.toName) : options.length === 0 ? noPayLinkLine(s, currency) : undefined;
  return (
    <MoneyRow
      sentence={settlementSentence(s, currentUserId, currency)}
      amount={formatCents(s.amountCents, currency)}
      member={members.find((m) => m.userId === s.toUserId)}
      name={s.toName}
      second={buttons ? why : undefined}
    >
      {buttons && (
        <>
          {/* No link while a payment waits: the money already went. */}
          {!waiting &&
            options.map((o, i) => (
              <a
                key={o.label}
                href={o.link.web}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={payLinkLabel(o.label, s.toName)}
                className={buttonClasses({ variant: i === 0 ? 'secondary' : 'quiet' })}
              >
                Pay with {o.label}
              </a>
            ))}
          <Button
            variant={options.length > 0 ? 'quiet' : 'secondary'}
            onClick={() => card.onPay(s)}
            disabled={card.settlePending || waiting}
            aria-label={`I've paid ${s.toName}`}
          >
            I've paid
          </Button>
        </>
      )}
    </MoneyRow>
  );
}

/** They owe you: the other person settles, and you can remind them. */
function ReceiptRow({ settlement: s, members = [], currentUserId, currency, ...card }: RowProps) {
  const reminded = !!card.remindedUserIds?.has(s.fromUserId);
  return (
    <MoneyRow
      sentence={settlementSentence(s, currentUserId, currency)}
      amount={formatCents(s.amountCents, currency)}
      member={members.find((m) => m.userId === s.fromUserId)}
      name={s.fromName}
    >
      {!card.readOnly && (
        <Button
          variant="quiet"
          icon={<Bell />}
          onClick={() => card.onRemind(s.fromUserId, s.fromName)}
          disabled={card.remindPending || reminded}
          aria-label={reminded ? undefined : `Remind ${s.fromName}`}
        >
          {reminded ? 'Reminded today' : 'Remind'}
        </Button>
      )}
    </MoneyRow>
  );
}

function FewestPayments(card: SettleUpCardProps) {
  if (card.myPayments.length === 0 && card.myReceipts.length === 0) {
    return <p className="text-sm text-text-secondary">You're all settled up.</p>;
  }
  return (
    <ul>
      {card.myPayments.map((s) => (
        <li key={`pay-${s.toUserId}`}>
          <PayRow {...card} settlement={s} />
        </li>
      ))}
      {card.myReceipts.map((s) => (
        <li key={`get-${s.fromUserId}`}>
          <ReceiptRow {...card} settlement={s} />
        </li>
      ))}
    </ul>
  );
}

function EveryonesBalance({ members = [], nonZeroBalances, currentUserId, currency }: SettleUpCardProps) {
  if (nonZeroBalances.length === 0) return <p className="text-sm text-text-secondary">Everyone's balance is zero.</p>;
  return (
    <ul>
      {nonZeroBalances.map((b) => (
        <li key={b.userId}>
          <MoneyRow
            sentence={balanceSentence(b, currentUserId, currency)}
            amount={formatAmount(Math.abs(b.balance), currency)}
            member={members.find((m) => m.userId === b.userId)}
            name={b.username}
          />
        </li>
      ))}
    </ul>
  );
}

/** Settle up: a switch between the netted "Fewest payments" plan and every member's balance. */
export default function SettleUpCard(props: SettleUpCardProps) {
  const { settleView } = props;
  return (
    <div>
      {/* The switch stands beside the label, and under it when there is no room for both. */}
      <div className="@container mt-6 mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <SectionLabel className="my-0">Settle up</SectionLabel>
        <SegmentedTablist
          label="Settle-up view"
          panelId="settle-view-panel"
          options={SETTLE_VIEWS}
          value={settleView}
          onChange={props.onSettleViewChange}
          className="grid max-w-80 flex-[1_1_16rem] grid-cols-2 @max-[12rem]:grid-cols-1 @max-[12rem]:rounded-xl gap-1"
          tabClassName="px-2 py-1 text-sm text-center leading-tight break-normal"
        />
      </div>
      <div id="settle-view-panel" role="tabpanel" aria-labelledby={`settle-view-panel-tab-${settleView}`}>
        {settleView === 'fewest' ? <FewestPayments {...props} /> : <EveryonesBalance {...props} />}
      </div>
    </div>
  );
}
