import { SET_SHEET_COPY } from '@festie/shared/constants/setSheetCopy';
import { clashLine, rowLabel, type RowClash, type RowPick, type RowTime } from '@festie/shared/utils/dayRows';
import { cn } from '../../lib/utils';
import Button from '../ui/Button';
import ClashNote from '../ui/ClashNote';
import PickMark, { PickSign } from './PickMark';
import PlainRow, { CONTROLS_ONLY, type PlainRowProps } from './PlainRow';

/** If `end` is there too, or null, the sign of the pick stands after the name. */
export interface SetRowProps extends PlainRowProps {
  /** The pick at the end. */
  pick?: RowPick;
  clash?: RowClash | null;
}

/** The one row of a set in a list that is not a time list. `time` and `strong` belong to TimeRow. */
export default function SetRow({ pick, clash, end, ...row }: SetRowProps & { time?: RowTime; strong?: boolean }) {
  const { name, spoken } = row.words;
  const hasEnd = end !== undefined;
  const failed = pick?.onPick && pick.sync === 'failed';
  return (
    <PlainRow
      {...row}
      label={rowLabel({ spoken, pick: pick?.current, clash, childrenSpoken: row.childrenSpoken })}
      sign={hasEnd && pick?.current && <PickSign priority={pick.current} />}
      note={clash && <ClashNote>{clashLine(clash)}</ClashNote>}
      end={hasEnd ? end : pick && <PickMark name={name} {...pick} />}
      endInLabel={!hasEnd && !pick?.onPick}
      foot={
        failed && (
          <div role="status" className={cn('flex basis-full flex-wrap items-center gap-x-3 gap-y-1 text-sm font-semibold text-text-danger', CONTROLS_ONLY)}>
            {SET_SHEET_COPY.status.pickNotSaved}
            {pick.onRetry && (
              <Button variant="quiet" onClick={pick.onRetry}>
                {SET_SHEET_COPY.status.retry}
              </Button>
            )}
          </div>
        )
      }
    />
  );
}
