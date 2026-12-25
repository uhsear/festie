import type { ReactNode } from 'react';
import type { CrewMember } from '@festie/shared/types';
import { memberAvatarUrl } from '@festie/shared/utils';
import { wordsBeforeAmount } from '@festie/shared/utils/moneyWords';
import Avatar from '../ui/Avatar';
import Row from '../ui/Row';

/** An amount at the end of a row. Text ink always: a colour would say good or bad about money. */
export function Amount({ children }: { children: string }) {
  return (
    <span className="text-[length:var(--font-size-16)] font-semibold tabular-nums text-text-primary [overflow-wrap:anywhere]">{children}</span>
  );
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
  waiting?: boolean;
  /** Buttons. They stand on the next line, under the words. */
  children?: ReactNode;
}

/** One line about money between two people. */
export default function MoneyRow({ sentence, amount, member, name, second, waiting, children }: MoneyRowProps) {
  return (
    <>
      <Row
        lead={<Avatar name={member?.name || member?.username || name} image={member && memberAvatarUrl(member)} size={40} decorative />}
        name={
          <>
            <span className="sr-only">{sentence}</span>
            <span aria-hidden="true">{wordsBeforeAmount(sentence, amount)}</span>
          </>
        }
        second={second}
        end={
          <span aria-hidden="true">
            <Amount>{amount}</Amount>
          </span>
        }
        waiting={waiting}
      />
      {children && <div className="flex flex-wrap gap-2 pt-1 pb-3 pl-13">{children}</div>}
    </>
  );
}
