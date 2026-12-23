import type { ReactNode } from 'react';
import FreshnessChip from './FreshnessChip';
import SaveStatusChip from './SaveStatusChip';

/**
 * The Lineup's freshness label (only once the data is no longer fresh; offline and queued states
 * included) and save state, with `children` between them. Bare chips, so the caller's row lays
 * them out and an idle line takes no room.
 */
export default function ScheduleStatusLine({ showSave, children }: { showSave: boolean; children?: ReactNode }) {
  return (
    <>
      <FreshnessChip surface="schedule" hideWhenFresh />
      {children}
      {showSave ? <SaveStatusChip /> : null}
    </>
  );
}
