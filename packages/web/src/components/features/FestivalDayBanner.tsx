import React, { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { Zap } from 'lucide-react';
import { COPY } from '@festie/shared/constants';
import { useUrgentBannerShowing } from '@festie/shared/hooks';
import { useHaptics } from '../../hooks/useHaptics';
import { useNowNextToday } from '../../hooks/useNowNext';
import { buttonClasses } from '../ui/Button';
import Notice from '../ui/Notice';

/**
 * FestivalDayBanner — offers the Now & Next page on festival days. Ported from legacy renderFestivalModeDayBanner in
 * public/app.js. The parent (AppShell) decides whether to render this at
 * all; once mounted it handles its own dismiss state for the current
 * session via sessionStorage (survives tab navigation, not reloads — that's
 * intentional so a page refresh re-surfaces the nudge).
 */
const DISMISS_KEY = 'festie-fm-day-banner-dismissed';

export default function FestivalDayBanner() {
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(DISMISS_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const { select } = useHaptics();
  // An SOS or urgent announcement is the only banner that matters then; the nudge returns when it clears.
  const urgentShowing = useUrgentBannerShowing();
  // The Now & Next strip on the Lineup opens the same page, so the nudge would only push the lineup down.
  const hasPickToday = useNowNextToday() !== null;

  const hidden = dismissed || urgentShowing || hasPickToday;

  const dismiss = () => {
    try {
      sessionStorage.setItem(DISMISS_KEY, 'true');
    } catch {
      /* sessionStorage unavailable */
    }
    setDismissed(true);
  };

  const enter = () => {
    select();
    dismiss();
  };

  // The status region stays mounted and fills later, so screen readers announce the nudge.
  return (
    <div role="status">
      {!hidden && (
        <Notice
          sign={Zap}
          title="It's a festival day."
          action={
            <Link
              to="/festival-mode"
              className={buttonClasses({ variant: 'utility' })}
              onClick={enter}
              data-testid="festival-day-banner-enter"
            >
              {COPY.nowNext.open}
            </Link>
          }
          onClose={dismiss}
          closeProps={{ label: 'Dismiss festival day reminder', 'data-testid': 'festival-day-banner-close' }}
          data-testid="festival-day-banner"
        />
      )}
    </div>
  );
}
