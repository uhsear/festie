import type { ReactNode } from 'react';
import { SET_SHEET_COPY } from '@festie/shared/constants/setSheetCopy';
import { clashLine, rowLabel, type RowClash, type RowPick, type RowTime, type RowWords } from '@festie/shared/utils/dayRows';
import { cn } from '../../lib/utils';
import { RowOpenButton } from '../features/ArtistName';
import Button from '../ui/Button';
import ClashNote from '../ui/ClashNote';
import { StageRail } from '../ui/StageName';
import PickMark, { PickSign, rowPressGuard } from './PickMark';

export interface SetRowProps {
  /** setRowWords() or timeRowWords(). */
  words: RowWords;
  stageColor?: string | null;
  /** Opens the set from the whole row. Without it the row is plain text to read. */
  onOpen?: () => void;
  /** The pick at the end. If `end` is there too, the sign stands after the name. */
  pick?: RowPick;
  clash?: RowClash | null;
  /** Another end: a quiet button, a tick box, words as a string ("15 min left"). Null: nothing stands at the end, and the sign is after the name. */
  end?: ReactNode;
  /** Extra lines under the words. */
  children?: ReactNode;
  /** The same lines for the label of the row, because the button of the row hides them from a screen reader. */
  childrenSpoken?: string;
  /** The first row of a list has no line above it. */
  first?: boolean;
  className?: string;
}

/** Only a control, or a group of them, takes a tap. Words beside the button of the row let it through, so they open the set too. */
const CONTROLS_ONLY = '[&_:is(button,a,input,label,[role=group])]:pointer-events-auto';

/** The one row of a set in a list that is not a time list. `time` and `strong` belong to TimeRow. */
export default function SetRow({
  words,
  stageColor,
  onOpen,
  pick,
  clash,
  end,
  children,
  childrenSpoken,
  first = false,
  className,
  time,
  strong = false,
}: SetRowProps & { time?: RowTime; strong?: boolean }) {
  const { name, line, spoken } = words;
  const hasEnd = end !== undefined;
  const rowEnd = hasEnd ? end : pick && <PickMark name={name} {...pick} />;
  const failed = pick?.onPick && pick.sync === 'failed';
  return (
    <div className={cn('relative flex gap-2', className)} {...rowPressGuard}>
      {onOpen && <RowOpenButton label={rowLabel({ spoken, pick: pick?.current, clash, childrenSpoken })} onClick={onOpen} />}
      {time && (
        <div aria-hidden={onOpen ? true : undefined} className="pointer-events-none relative min-w-11 shrink-0 py-2.5 leading-[1.35] tabular-nums">
          {/* The line box of the name around smaller figures, so the two stand on one line. */}
          <span className="block text-base leading-[1.35]">
            <span className="text-sm font-semibold leading-[1.35] text-text-primary">{time.time}</span>
          </span>
          {time.period && <span className="block text-xs text-text-secondary">{time.period}</span>}
        </div>
      )}
      {/* The end goes under the words by itself where the words would get less than 8rem. */}
      <div
        className={cn(
          'relative flex min-h-14 min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 py-2.5 pl-4',
          onOpen && 'pointer-events-none',
          !first && 'border-t border-border-edge',
        )}
      >
        <StageRail color={stageColor} className="absolute inset-y-2.5 left-0" />
        {/* The button of the row says all of this. */}
        <div aria-hidden={onOpen ? true : undefined} className="min-w-[min(8rem,100%)] flex-1 [overflow-wrap:anywhere]">
          <div className="flex items-start gap-2 text-base leading-[1.35]">
            <p className={cn('line-clamp-3 min-w-0 text-text-primary', strong ? 'font-bold' : 'font-semibold')}>{name}</p>
            {hasEnd && pick?.current && (
              <span className="flex h-lh items-center">
                <PickSign priority={pick.current} />
              </span>
            )}
          </div>
          {line && <p className="text-sm leading-[1.35] text-text-secondary">{line}</p>}
          {clash && (
            <div className="mt-1 flex">
              <ClashNote>{clashLine(clash)}</ClashNote>
            </div>
          )}
          {children && <div className="mt-1 text-sm leading-[1.35] text-text-secondary">{children}</div>}
        </div>
        {rowEnd && (
          // A sign to read is in the label of the row already.
          <div
            aria-hidden={onOpen && !hasEnd && !pick?.onPick ? true : undefined}
            className={cn(
              'flex min-w-0 max-w-full items-center',
              CONTROLS_ONLY,
              typeof end === 'string' && 'text-sm font-semibold leading-[1.35] text-text-primary',
              // The end keeps its place at the edge when it goes under the words. The open pills start with the words.
              'ml-auto has-[[role=group]]:ml-0',
            )}
          >
            {rowEnd}
          </div>
        )}
        {failed && (
          <div role="status" className={cn('flex basis-full flex-wrap items-center gap-x-3 gap-y-1 text-sm font-semibold text-text-danger', CONTROLS_ONLY)}>
            {SET_SHEET_COPY.status.pickNotSaved}
            {pick.onRetry && (
              <Button variant="quiet" onClick={pick.onRetry}>
                {SET_SHEET_COPY.status.retry}
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
