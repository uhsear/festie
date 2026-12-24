import { useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAuthStore, useCrewStore } from '@festie/shared/stores';
import { useActiveCrew, useActiveSos } from '@festie/shared/hooks';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import SosRaiseButton from '../crew/SosRaiseButton';

/**
 * With no crew for the selected festival, only Picks and Crew open another one, so SOS came and went by the pages
 * visited. Mounted only while a crew is missing: a saved crew costs no extra request.
 */
function OpenDefaultCrew() {
  useActiveCrew();
  return null;
}

/**
 * The one persistent SOS control, mounted once in the app shell. It is the last item of the tab row:
 * after More in the tab bar (or rail) below lg, at the end of the header from lg. It is in the layout flow
 * there, so it covers no row and the page reserves no room for it. It hides while your own SOS is live
 * (the banner carries the way out) and for guests or users with no open crew.
 *
 * The portal target is one stable node that moves between the two slots, so a resize or a rotation across
 * lg never remounts the button: an open confirm dialog and its typed message survive.
 */
export default function SosDock() {
  const userId = useAuthStore((s) => s.user?.id);
  const crewId = useCrewStore((s) => s.activeCrew?.id);
  const needsCrew = useCrewStore((s) => !s.activeCrew && s.crews.length > 0);
  const entries = useActiveSos();
  const visible = !!userId && !!crewId && !entries.some((e) => e.userId === userId);
  const wide = useMediaQuery('(min-width: 64rem)');
  const [host] = useState(() => document.createElement('div'));
  useLayoutEffect(() => {
    if (!visible) return;
    document.getElementById(wide ? 'sos-slot-top' : 'sos-slot-bar')?.append(host);
    // An empty host left in the slot would defeat its empty:hidden and leave a blank.
    return () => host.remove();
  }, [wide, host, visible]);
  if (!visible || !crewId) return needsCrew ? <OpenDefaultCrew /> : null;

  return createPortal(
    <section aria-label="SOS" className="flex">
      <SosRaiseButton crewId={crewId} alerting={entries.length > 0} />
    </section>,
    host,
  );
}
