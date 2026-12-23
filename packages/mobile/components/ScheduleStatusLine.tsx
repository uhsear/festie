import type { ReactNode } from 'react';
import FreshnessChip from './FreshnessChip';
import SaveStatusChip from './SaveStatusChip';

/**
 * The Lineup's freshness chip (stale, offline or queued changes only) and save state, with
 * `children` between them. Bare chips, so the caller's row lays them out and an idle line takes
 * no room.
 */
export default function ScheduleStatusLine({ showSave, children }: { showSave: boolean; children?: ReactNode }) {
  return (
    <>
      <FreshnessChip surface="schedule" />
      {children}
      {showSave ? <SaveStatusChip /> : null}
    </>
  );
}
