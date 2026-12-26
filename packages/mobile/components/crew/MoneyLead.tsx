import type { ReactNode } from 'react';
import { View } from 'react-native';
import { CREW_LEAD_COPY } from '@festie/shared/constants/crewLeadCopy';
import { useUIStore } from '@festie/shared/stores';
import { buttonSize } from '@festie/shared/tokens';
import type { CrewMember, CrewSettlement } from '@festie/shared/types';
import { payOptionsFor } from '@festie/shared/utils';
import type { MoneyLead as Lead } from '@festie/shared/utils/crewLead';
import { waitingLeadLine } from '@festie/shared/utils/moneyWords';
import { makeStyles, useTokens } from '../../hooks/useTokens';
import Button from '../Button';
import QuietFact from '../QuietFact';
import Sign from '../Sign';
import StatusWord from '../StatusWord';
import CrewLead from './CrewLead';

export type PayLink = ReturnType<typeof payOptionsFor>[number]['link'];

interface MoneyLeadProps {
  lead: Lead;
  members: CrewMember[];
  currentUserId: string;
  currency: string;
  settling: boolean;
  /** Why there is no pay button for the one person you owe. */
  noLink?: string;
  /** Why nobody can change anything any more. */
  lockedNote?: string;
  /** The "Add expense" button. It is shown when that is the next step. */
  add: ReactNode;
  onPay: (settlement: CrewSettlement) => void;
  onOpenLink: (link: PayLink) => void;
}

function WaitingFact({ lead, members, currentUserId }: Pick<MoneyLeadProps, 'lead' | 'members' | 'currentUserId'>) {
  const failedIds = useUIStore((s) => s.failedSync).map((f) => f.clientId);
  const { state, text } = waitingLeadLine(lead.payments, failedIds, members, currentUserId);
  if (!state) return <QuietFact>{text}</QuietFact>;
  return <StatusWord kind={state === 'failed' ? 'failed' : 'waiting'}>{text}</StatusWord>;
}

/** Pay one person: their first pay link is the filled button, "I've paid" stands beside it, more links go below. */
export function PayButtons({
  settlement,
  currency,
  settling,
  onPay,
  onOpenLink,
}: Pick<MoneyLeadProps, 'currency' | 'settling' | 'onPay' | 'onOpenLink'> & { settlement: CrewSettlement }) {
  const styles = useStyles();
  const [first, ...others] = payOptionsFor(settlement, currency);
  const paid = {
    label: "I've paid",
    accessibilityLabel: `I've paid ${settlement.toName}`,
    disabled: settling,
    size: 'lg',
    onPress: () => onPay(settlement),
  } as const;
  if (!first) return <Button {...paid} fullWidth />;
  return (
    <View style={styles.pay}>
      <View style={styles.payRow}>
        <Button
          size="lg"
          icon={(size, color) => <Sign name="external-link" size={size} color={color} />}
          label={`Pay with ${first.label}`}
          accessibilityLabel={`Pay with ${first.label}: ${settlement.toName}`}
          onPress={() => onOpenLink(first.link)}
          style={styles.payMain}
        />
        <Button {...paid} variant="secondary" style={styles.payOther} />
      </View>
      {others.length > 0 ? (
        <View style={styles.payMore}>
          {others.map((o) => (
            <Button
              key={o.label}
              variant="quiet"
              label={`Pay with ${o.label}`}
              accessibilityLabel={`Pay with ${o.label}: ${settlement.toName}`}
              onPress={() => onOpenLink(o.link)}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** The answer at the top of Money and its next step. moneyLead() in @festie/shared decides which one. */
export default function MoneyLead({ lead, noLink, lockedNote, add, ...pay }: MoneyLeadProps) {
  const t = useTokens();
  const { members, currentUserId } = pay;
  const copy = CREW_LEAD_COPY.money;
  const only = lead.person && lead.kind === 'owe' ? lead.settlements[0] : undefined;
  const title = { owe: copy.owe(lead.person?.name), waiting: copy.owe(lead.person?.name), owed: copy.owed, even: undefined }[lead.kind];
  const waits = lead.kind === 'waiting';
  const direct = lead.main === 'paid' && noLink;
  return (
    <CrewLead
      small
      title={title}
      figure={lead.figure ?? copy.even}
      facts={
        waits || direct || lockedNote ? (
          <>
            {waits ? <WaitingFact {...{ lead, members, currentUserId }} /> : null}
            {direct ? <QuietFact>{noLink}</QuietFact> : null}
            {lockedNote ? (
              <QuietFact sign={<Sign name="lock" size={t.iconSize.sm} color={t.colors.text.secondary} />}>{lockedNote}</QuietFact>
            ) : null}
          </>
        ) : undefined
      }
      actions={lead.main === 'add-expense' ? add : lead.main && only ? <PayButtons settlement={only} {...pay} /> : undefined}
    />
  );
}

const useStyles = makeStyles((t) => ({
  pay: { gap: t.spacing[2] },
  // Reversed, so the filled button keeps the bottom line when both do not fit on one.
  payRow: { flexDirection: 'row', flexWrap: 'wrap-reverse', alignItems: 'center', gap: t.spacing[2], minHeight: buttonSize.lg.height },
  payMain: { flexGrow: 4, flexShrink: 1 },
  payOther: { flexGrow: 1, flexShrink: 1 },
  payMore: { flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing[2] },
}));
