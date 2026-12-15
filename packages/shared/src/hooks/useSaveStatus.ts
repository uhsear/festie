import { useEffect, useMemo, useState } from 'react';
import { useFestivalDataStore } from '../stores/festivalDataStore';
import { useUIStore } from '../stores/uiStore';
import { SAVED_CHIP_MS, saveStatus, type SaveStatusKind } from '../utils/saveStatus';

/** The lineup header's save-state chip, from profile writes and the offline queue. */
export function useSaveStatus(): { kind: SaveStatusKind; label: string } | null {
  const savesInFlight = useFestivalDataStore((s) => s.savesInFlight);
  const failedPicks = useFestivalDataStore(
    (s) => Object.values(s.pickSync).filter((entry) => entry.state === 'failed').length,
  );
  const lastSavedAt = useFestivalDataStore((s) => s.lastSavedAt);
  const offline = useUIStore((s) => s.offlineMode);
  const pendingSync = useUIStore((s) => s.pendingSync);
  const failedSync = useUIStore((s) => s.failedSync.length);

  // Re-evaluate once "Saved" is due to expire so the chip clears without another store change.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (lastSavedAt === null) return;
    const left = lastSavedAt + SAVED_CHIP_MS - Date.now();
    if (left <= 0) {
      setNow(Date.now());
      return;
    }
    setNow(Date.now());
    const id = setTimeout(() => setNow(Date.now()), left);
    return () => clearTimeout(id);
  }, [lastSavedAt]);

  return useMemo(
    () => saveStatus({ savesInFlight, failedPicks, failedSync, offline, pendingSync, lastSavedAt }, now),
    [savesInFlight, failedPicks, failedSync, offline, pendingSync, lastSavedAt, now],
  );
}
