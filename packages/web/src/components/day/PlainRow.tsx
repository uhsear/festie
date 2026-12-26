import type { ReactNode } from 'react';
import { rowLabel, type RowTime, type RowWords } from '@festie/shared/utils/dayRows';
import { cn } from '../../lib/utils';
import { RowOpenButton } from '../features/ArtistName';
import { StageRail } from '../ui/StageName';

export interface PlainRowProps {
  /** setRowWords() or timeRowWords(). */
  words: RowWords;
  stageColor?: string | null;
  /** Opens the set from the whole row. Without it the row is plain text to read. */
  onOpen?: () => void;
  /** A quiet button, a tick box, words as a string ("15 min left"). Null: nothing stands at the end. */
  end?: ReactNode;
  /** Extra lines under the words. */
  children?: ReactNode;
  /** The same lines for the label of the row, because the button of the row hides them from a screen reader. */
  childrenSpoken?: string;
  /** The first row of a list has no line above it. */
  first?: boolean;
  className?: string;
}

/** What SetRow adds for a pick and a clash. */
interface SetRowParts {
  label?: string;
  time?: RowTime;
  strong?: boolean;
  /** After the name. */
  sign?: ReactNode;
  /** Under the line of the time and the stage. */
  note?: ReactNode;
  /** The end is a sign to read, and the label of the row says it already. */
  endInLabel?: boolean;
  /** Under the whole row. */
  foot?: ReactNode;
}

/** Only a control, or a group of them, takes a tap. Words beside the button of the row let it through, so they open the set too. */
export const CONTROLS_ONLY = '[&_:is(button,a,input,label,[role=group])]:pointer-events-auto';

/** SetRow without a pick or a clash. A page that shows neither uses this, so it does not load their code. */
export default function PlainRow({
  words,
  stageColor,
  onOpen,
  end,
  children,
  childrenSpoken,
  first = false,
  className,
  label,
  time,
  strong = false,
  sign,
  note,
  endInLabel = false,
  foot,
}: PlainRowProps & SetRowParts) {
  const { name, line, spoken } = words;
  return (
    <div className={cn('relative flex gap-2', className)}>
      {onOpen && <RowOpenButton label={label ?? rowLabel({ spoken, childrenSpoken })} onClick={onOpen} />}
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
            {sign && <span className="flex h-lh items-center">{sign}</span>}
          </div>
          {line && <p className="text-sm leading-[1.35] text-text-secondary">{line}</p>}
          {note && <div className="mt-1 flex">{note}</div>}
          {children && <div className="mt-1 text-sm leading-[1.35] text-text-secondary">{children}</div>}
        </div>
        {end && (
          <div
            aria-hidden={(onOpen && endInLabel) || undefined}
            className={cn(
              'flex min-w-0 max-w-full items-center',
              CONTROLS_ONLY,
              typeof end === 'string' && 'text-sm font-semibold leading-[1.35] text-text-primary',
              // The end keeps its place at the edge when it goes under the words. The open pills start with the words.
              'ml-auto has-[[role=group]]:ml-0',
            )}
          >
            {end}
          </div>
        )}
        {foot}
      </div>
    </div>
  );
}
