import { useState } from 'react';
import { Platform, ScrollView, Text, View } from 'react-native';
import type { ExpenseIconKey } from '@festie/shared/constants';
import { useUIStore } from '@festie/shared/stores';
import { rowSyncState } from '@festie/shared/utils';
import { GOES_OUT_LINE } from '@festie/shared/utils/moneyWords';
import { makeStyles, typeScaleCap, typeStyle, useTokens } from '../../hooks/useTokens';
import { MODAL_LEAVE_MS } from '../../lib/ask';
import { EXPENSE_SIGN } from '../../lib/expenseIcon';
import CrewSyncMarker from '../CrewSyncMarker';
import QuietFact from '../QuietFact';
import Row from '../Row';
import SheetShell from '../SheetShell';
import Sign from '../Sign';
import { Amount } from './MoneyRow';

export type ExpenseAct = 'edit' | 'remove';

interface ExpenseRowProps {
  item: { id: string; _optimistic?: boolean };
  /** What the money was for. The row and the title of the sheet show all of it. */
  name: string;
  icon: ExpenseIconKey;
  amount: string;
  /** "Sam paid", or "Planned". */
  kind: string;
  splitCount: number;
  /** "Your share $12.40" or "Not in your split". */
  shareLine: string | null;
  /** "Added by Alex · Edited by Sam 2h ago". */
  trailLine: string | null;
  /** "22h ago". */
  addedLine: string | null;
  canEdit: boolean;
  canRemove: boolean;
  /** A create that the server has not answered: the row looks like the saved one but does not open yet. */
  saving: boolean;
  divider?: boolean;
  onSelect: (act: ExpenseAct) => void;
}

function Lines({ lines }: { lines: (string | null)[] }) {
  const styles = useStyles();
  return lines.map((line) =>
    line ? (
      <Text key={line} style={styles.line}>
        {line}
      </Text>
    ) : null,
  );
}

/** The facts of one expense and what you may do with it. */
function ExpenseSheet({ open, onClose, paid, ...e }: ExpenseRowProps & { open: boolean; onClose: () => void; paid: string }) {
  const t = useTokens();
  const styles = useStyles();
  const small = { size: t.iconSize.sm, color: t.colors.text.secondary };
  const choose = (act: ExpenseAct) => () => {
    onClose();
    // The form is the next sheet, and iOS shows no second Modal while this one leaves.
    if (Platform.OS === 'ios') setTimeout(() => e.onSelect(act), MODAL_LEAVE_MS);
    else e.onSelect(act);
  };
  return (
    <SheetShell visible={open} onClose={onClose} title={e.name} backdropLabel="Close">
      <ScrollView style={styles.body} contentContainerStyle={styles.content}>
        <Text style={styles.line}>{paid}</Text>
        <Text style={styles.figure} maxFontSizeMultiplier={typeScaleCap('display-lg')}>
          {e.amount}
        </Text>
        <View style={styles.facts}>
          {e.shareLine ? <QuietFact sign={<Sign name="wallet" {...small} />}>{e.shareLine}</QuietFact> : null}
          {e.addedLine ? <QuietFact sign={<Sign name="clock" {...small} />}>{e.addedLine}</QuietFact> : null}
          {e.trailLine ? <QuietFact sign={<Sign name="pencil" {...small} />}>{e.trailLine}</QuietFact> : null}
        </View>
        <View>
          {e.canEdit ? (
            <Row lead={<Sign name="pencil" size={t.iconSize.md} color={t.colors.text.secondary} />} name="Edit" onPress={choose('edit')} />
          ) : null}
          {e.canRemove ? (
            <Row
              lead={<Sign name="trash-2" size={t.iconSize.md} color={t.colors.text.danger} />}
              name="Remove"
              tone="danger"
              divider={e.canEdit}
              onPress={choose('remove')}
            />
          ) : null}
        </View>
      </ScrollView>
    </SheetShell>
  );
}

/**
 * One expense. With something to do, a tap opens the sheet with the facts and the acts. Without, the row itself says
 * everything.
 */
export default function ExpenseRow(props: ExpenseRowProps) {
  const { item, name, icon, amount, kind, splitCount, shareLine, trailLine, canEdit, canRemove, saving, divider } = props;
  const t = useTokens();
  const [open, setOpen] = useState(false);
  const failedIds = useUIStore((s) => s.failedSync).map((f) => f.clientId);
  const state = rowSyncState(item, failedIds);
  const paid = splitCount > 0 ? `${kind}, split ${splitCount} ${splitCount === 1 ? 'way' : 'ways'}` : kind;
  const hasActs = canEdit || canRemove;
  const short = shareLine ? `${kind}. ${shareLine}` : kind;
  return (
    <>
      <Row
        lead={<Sign name={EXPENSE_SIGN[icon]} size={t.iconSize.md} color={t.colors.text.secondary} />}
        name={name}
        second={
          <>
            <Lines lines={hasActs ? [short] : [paid, shareLine, trailLine, state === 'pending' ? GOES_OUT_LINE : null]} />
            {state === 'failed' ? <CrewSyncMarker item={item} /> : null}
          </>
        }
        end={<Amount>{amount}</Amount>}
        waiting={state === 'pending'}
        divider={divider && state !== 'pending'}
        onPress={hasActs && !saving ? () => setOpen(true) : undefined}
      />
      {hasActs ? <ExpenseSheet {...props} open={open} onClose={() => setOpen(false)} paid={paid} /> : null}
    </>
  );
}

const useStyles = makeStyles((t) => ({
  line: { ...typeStyle('label', 400, { brandFace: true }), color: t.colors.text.secondary },
  body: { flexGrow: 0, flexShrink: 1 },
  content: { gap: t.spacing[3] },
  figure: { ...typeStyle('display-lg', 700, { tabular: true }), color: t.colors.text.primary },
  facts: { gap: 6 },
}));
