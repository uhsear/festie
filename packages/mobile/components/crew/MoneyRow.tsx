import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import { useUIStore } from '@festie/shared/stores';
import type { CrewMember } from '@festie/shared/types';
import { memberAvatarUrl, rowSyncState } from '@festie/shared/utils';
import { GOES_OUT_LINE, wordsBeforeAmount } from '@festie/shared/utils/moneyWords';
import { makeStyles, typeStyle } from '../../hooks/useTokens';
import Avatar from '../Avatar';
import Row from '../Row';

/** An amount at the end of a row. Text ink always: a colour would say good or bad about money. */
export function Amount({ children }: { children: string }) {
  return <Text style={useStyles().amount}>{children}</Text>;
}

interface MoneyRowProps {
  /** The whole sentence, which a screen reader hears: "You owe Sam $20.00". The amount at its end is drawn at the end of the row. */
  sentence: string;
  amount: string;
  /** Whose face stands first. */
  member?: CrewMember;
  /** The name for the face of somebody who left the crew. */
  name: string;
  second?: ReactNode;
  /** A payment that may still wait on this phone. */
  payment?: { id: string; _optimistic?: boolean };
  /** The words for a payment that the server refused. */
  refused?: ReactNode;
  divider?: boolean;
  /** Buttons. They stand on the next line, under the words. */
  children?: ReactNode;
}

/** One line about money between two people. The web twin has the same parts. */
export default function MoneyRow({ sentence, amount, member, name, second, payment, refused, divider, children }: MoneyRowProps) {
  const styles = useStyles();
  const failedIds = useUIStore((s) => s.failedSync).map((f) => f.clientId);
  const state = payment ? rowSyncState(payment, failedIds) : null;
  return (
    <View>
      <Row
        lead={<Avatar name={member?.name || member?.username || name} image={member && memberAvatarUrl(member)} size={40} decorative />}
        name={
          <Text style={styles.words} accessibilityLabel={sentence}>
            {wordsBeforeAmount(sentence, amount)}
          </Text>
        }
        second={state === 'pending' ? GOES_OUT_LINE : state === 'failed' ? refused : second}
        end={
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Amount>{amount}</Amount>
          </View>
        }
        waiting={state === 'pending'}
        divider={divider && state !== 'pending'}
      />
      {children ? <View style={styles.buttons}>{children}</View> : null}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  words: {
    ...typeStyle('body', 600),
    lineHeight: Math.round(t.fontSize[16] * 1.3),
    color: t.colors.text.primary,
  },
  amount: {
    ...typeStyle('body', 600, { tabular: true }),
    color: t.colors.text.primary,
    textAlign: 'right',
  },
  // Under the words: the face (40) and the gap beside it.
  buttons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: t.spacing[2],
    paddingTop: t.spacing[1],
    paddingBottom: t.spacing[3],
    paddingLeft: 40 + t.spacing[3],
  },
}));
