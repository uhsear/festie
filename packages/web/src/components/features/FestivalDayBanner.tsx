import React, { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { COPY } from '@festie/shared/constants';
import { useUrgentBannerShowing } from '@festie/shared/hooks';
import { useHaptics } from '../../hooks/useHaptics';
import { useNowNextFocus } from './NowNextStrip';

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
  // The Now & Next strip under the sub-header opens the same page, so the nudge would only push the lineup down.
  const stripShowing = useNowNextFocus() !== null;

  if (dismissed || urgentShowing || stripShowing) return null;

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

  return (
    <div
      className="flex items-center justify-between gap-2.5 bg-[linear-gradient(90deg,var(--color-aqua-a15),var(--color-aqua-a06))] border border-[var(--color-aqua-a3)] rounded-lg py-1 px-4 mx-3 my-1 text-sm text-text-primary animate-[fm-day-banner-slide_0.3s_ease-out]"
      role="status"
      data-testid="festival-day-banner"
    >
      <span className="flex-1">
        It&apos;s a festival day.
      </span>
      <Link
        to="/festival-mode"
        className="shrink-0 flex items-center bg-accent-aqua text-[var(--text-on-light-accent)] border-none rounded-xl py-2 px-3.5 text-[length:var(--font-size-14)] font-semibold cursor-pointer min-h-11 hover:bg-[var(--color-accent-aqua-hover)] press-scale transition-[scale,background-color,border-color,color,opacity] duration-(--duration-fast) ease-(--ease-out) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua"
        onClick={enter}
        data-testid="festival-day-banner-enter"
      >
        {COPY.nowNext.open}
      </Link>
      <button
        type="button"
        className="shrink-0 bg-transparent border-none text-text-secondary cursor-pointer text-xl p-0 px-1 leading-none min-h-11 min-w-11 hover:text-text-primary press-scale transition-[scale,background-color,border-color,color,opacity] duration-(--duration-fast) ease-(--ease-out)"
        onClick={dismiss}
        aria-label="Dismiss festival day reminder"
        data-testid="festival-day-banner-close"
      >
        ×
      </button>
    </div>
  );
}
