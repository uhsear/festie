import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { SET_SHEET_COPY } from '@festie/shared/constants';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { useFestivalDataStore } from '@festie/shared/stores/festivalDataStore';
import { useOpeningCount } from '../../hooks/useReturnFocus';
import { useToast } from '../../lib/toastContext';
import DetailPanel from './DetailPanel';

/** The set sheet. It reads the open set itself, so opening or closing it does not render the shell again. */
export default function SetSheetHost() {
  const detailSet = useUIStore((s) => s.detailSet);
  const setDetailSet = useUIStore((s) => s.setDetailSet);
  const detailAutoSpotify = useUIStore((s) => s.detailAutoSpotify);
  const setDetailAutoSpotify = useUIStore((s) => s.setDetailAutoSpotify);

  // The set sheet keeps its last set while it slides away.
  const [lastDetailSet, setLastDetailSet] = useState(detailSet);
  if (detailSet && detailSet !== lastDetailSet) setLastDetailSet(detailSet);
  const shownSet = detailSet ?? lastDetailSet;
  const [detailOpening, keepDetailMount] = useOpeningCount(detailSet !== null);
  // The sheet records and clears it. A reopen during the exit skips the clearing, so each opening starts without one.
  const detailOpenerRef = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    detailOpenerRef.current = null;
  }, [detailOpening]);
  const closeDetailPanel = useCallback(() => {
    setDetailSet(null);
    setDetailAutoSpotify(false);
  }, [setDetailSet, setDetailAutoSpotify]);

  // detailSet is the copy taken when the sheet opened; the lineup holds the set as the organizer has it now.
  const detailId = detailSet?.id;
  const liveSet = useFestivalDataStore((s) => (shownSet ? s.sets.find((x) => x.id === shownSet.id) : undefined));
  // Read from currentFestival, which changes together with the sets: currentFestivalId changes before they load.
  const lineupFestivalId = useFestivalDataStore((s) => (s.sets.length > 0 ? s.currentFestival?.id : undefined));
  const { toast } = useToast();
  // The open set as last seen in a lineup. Only a set that was there can be removed: one from an API reply may never be.
  const seenInLineup = useRef<{ setId: string; festivalId: string } | null>(null);
  useEffect(() => {
    const seen = seenInLineup.current;
    if (!detailId) {
      seenInLineup.current = null;
    } else if (liveSet) {
      seenInLineup.current = lineupFestivalId ? { setId: detailId, festivalId: lineupFestivalId } : null;
    } else if (seen && seen.setId === detailId && seen.festivalId === lineupFestivalId) {
      seenInLineup.current = null;
      closeDetailPanel();
      toast(SET_SHEET_COPY.setLink.gone.message, 'info');
    }
  }, [detailId, liveSet, lineupFestivalId, closeDetailPanel, toast]);

  if (!shownSet) return null;
  return (
    <DetailPanel
      key={detailOpening}
      open={detailSet !== null}
      set={liveSet ?? shownSet}
      autoOpenSpotify={detailAutoSpotify}
      onClose={closeDetailPanel}
      onCatch={() => {
        keepDetailMount();
        setDetailSet(shownSet);
      }}
      openerRef={detailOpenerRef}
    />
  );
}
