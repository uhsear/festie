import { ExternalLink, Lock, Plus } from 'lucide-react';
import { CREW_LEAD_COPY } from '@festie/shared/constants/crewLeadCopy';
import { useUIStore } from '@festie/shared/stores/uiStore';
import type { CrewMember, CrewSettlement } from '@festie/shared/types';
import { payOptionsFor } from '@festie/shared/utils';
import type { MoneyLead as Lead } from '@festie/shared/utils/crewLead';
import { crewFormCopy } from '@festie/shared/utils/crewFormCopy';
import { waitingLeadLine } from '@festie/shared/utils/moneyWords';
import ActionRow from '../ui/ActionRow';
import Button, { buttonClasses } from '../ui/Button';
import QuietFact from '../ui/QuietFact';
import StatusWord from '../ui/StatusWord';
import CrewLead from './CrewLead';

/** Why there is no pay button for this person. */
export function noPayLinkLine(s: CrewSettlement, currency: string): string {
  return Object.values(s.payeeHandles).some(Boolean)
    ? `${s.toName}'s payment apps don't support ${currency}. Pay them directly, then confirm here.`
    : CREW_LEAD_COPY.money.noPayName;
}

/** The name of a payment link for a screen reader. */
export const payLinkLabel = (app: string, name: string) => `Pay with ${app}: ${name} (opens in a new tab)`;

interface MoneyLeadProps {
  lead: Lead;
  members: CrewMember[];
  currentUserId: string;
  currency: string;
  settlePending: boolean;
  onPay: (settlement: CrewSettlement) => void;
  onAdd: () => void;
}

function WaitingFact({ lead, members, currentUserId }: Pick<MoneyLeadProps, 'lead' | 'members' | 'currentUserId'>) {
  const failedIds = useUIStore((s) => s.failedSync).map((f) => f.clientId);
  const { state, text } = waitingLeadLine(lead.payments, failedIds, members, currentUserId);
  if (!state) return <QuietFact>{text}</QuietFact>;
  return <StatusWord kind={state === 'failed' ? 'failed' : 'waiting'}>{text}</StatusWord>;
}

/** Pay one person: their first pay link is the filled button, "I've paid" stands beside it, more links go below. */
function PayButtons({ settlement, currency, settlePending, onPay }: Pick<MoneyLeadProps, 'currency' | 'settlePending' | 'onPay'> & { settlement: CrewSettlement }) {
  const [first, ...others] = payOptionsFor(settlement, currency);
  const link = { target: '_blank', rel: 'noopener noreferrer' };
  const paid = { 'aria-label': `I've paid ${settlement.toName}`, disabled: settlePending, onClick: () => onPay(settlement) };
  if (!first) return <ActionRow main={{ label: "I've paid", ...paid }} />;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap-reverse items-center gap-2">
        {/* A link and not a button, so a phone opens the app that owns the address. */}
        <a
          {...link}
          href={first.link.web}
          aria-label={payLinkLabel(first.label, settlement.toName)}
          className={buttonClasses({ size: 'lg', hasIcon: true, className: 'max-w-full flex-[4_1_auto]' })}
        >
          <ExternalLink aria-hidden="true" /> Pay with {first.label}
        </a>
        <Button {...paid} size="lg" variant="secondary" className="max-w-full flex-[1_1_auto]">
          I've paid
        </Button>
      </div>
      {others.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {others.map((o) => (
            <a key={o.label} {...link} href={o.link.web} aria-label={payLinkLabel(o.label, settlement.toName)} className={buttonClasses({ variant: 'quiet' })}>
              Pay with {o.label}
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

/** The answer at the top of Money and its next step. moneyLead() in @festie/shared decides which one. */
export default function MoneyLead({ lead, members, currentUserId, currency, settlePending, onPay, onAdd }: MoneyLeadProps) {
  const copy = CREW_LEAD_COPY.money;
  const only = lead.person && lead.kind === 'owe' ? lead.settlements[0] : undefined;
  const title = { owe: copy.owe(lead.person?.name), waiting: copy.owe(lead.person?.name), owed: copy.owed, even: undefined }[lead.kind];
  const facts = [
    lead.kind === 'waiting' && <WaitingFact key="waiting" {...{ lead, members, currentUserId }} />,
    lead.main === 'paid' && only && <QuietFact key="how">{noPayLinkLine(only, currency)}</QuietFact>,
    lead.readOnly && (
      <QuietFact key="ended" sign={<Lock />}>
        {crewFormCopy.readOnly}
      </QuietFact>
    ),
  ].filter(Boolean);

  return (
    <CrewLead
      small
      title={title}
      figure={lead.figure ?? copy.even}
      facts={facts.length > 0 ? facts : undefined}
      actions={
        lead.main === 'add-expense' ? (
          <ActionRow main={{ id: 'add-expense-new', label: 'Add expense', icon: <Plus />, onClick: onAdd }} />
        ) : lead.main && only ? (
          <PayButtons settlement={only} {...{ currency, settlePending, onPay }} />
        ) : undefined
      }
    />
  );
}
