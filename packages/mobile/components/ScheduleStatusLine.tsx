import FreshnessChip from './FreshnessChip';
import SaveStatusChip from './SaveStatusChip';

/**
 * The Lineup's freshness chip (stale, offline or queued changes only) and save state. Bare chips,
 * so the caller's row lays them out and an idle line takes no room.
 */
export default function ScheduleStatusLine({ showSave }: { showSave: boolean }) {
  return (
    <>
      <FreshnessChip surface="schedule" />
      {showSave ? <SaveStatusChip /> : null}
    </>
  );
}
