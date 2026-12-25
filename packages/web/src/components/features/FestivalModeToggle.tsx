import { Link, useLocation } from '@tanstack/react-router';
import { COPY } from '@festie/shared/constants';
import { useAuthStore, useFestivalStore } from '@festie/shared/stores';
import { festivalStatus } from '@festie/shared/utils';
import { CONCEPT_ICON } from '@/lib/conceptIcons';
import { useHaptics } from '../../hooks/useHaptics';
import { cn } from '@/lib/utils';

const NowNextIcon = CONCEPT_ICON.nowNext;

/** The Now & Next pill in the header. `compact` shows only the sign on a phone, for when the header has a notice to show. */
export default function FestivalModeToggle({ compact = false }: { compact?: boolean }) {
  const { select } = useHaptics();
  const guest = useAuthStore((s) => !s.user);
  const location = useLocation();
  const active = location.pathname === '/festival-mode';
  const currentFestival = useFestivalStore((s) => s.currentFestival);
  const days = useFestivalStore((s) => s.days);
  // The glow says "it is happening"; a festival that has not started or has ended keeps the plain chosen look.
  const glow = active && festivalStatus(currentFestival, days) === 'ongoing';

  return (
    <Link
      to="/festival-mode"
      onClick={select}
      // Same name as mobile's Now & Next screen; it equals the visible text
      // when shown (WCAG 2.5.3).
      aria-label={COPY.nowNext.name}
      aria-current={active ? 'page' : undefined}
      title={COPY.nowNext.name}
      data-testid="festival-mode-toggle"
      className={cn(
        'inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-full border px-3 min-[375px]:px-3.5 no-underline',
        'transition-[background-color,border-color,color,scale] duration-(--duration-med) ease-(--ease-out) press-scale',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua',
        active
          ? cn('border-accent-aqua bg-bg-chosen text-text-chosen', glow && 'shadow-lg shadow-accent-aqua/20')
          : 'border-border-edge text-text-primary hover:bg-[var(--color-overlay-5)]',
      )}
    >
      <NowNextIcon className="size-4" aria-hidden="true" />
      {/* The sign only where the header has no room for the words; aria-label keeps the name. A guest needs the room
          of "Sign in" too. The rem width is the same limit at the default font size: it also hides the words when
          large text makes them too wide. */}
      <span
        className={cn(
          'whitespace-nowrap text-sm font-semibold',
          guest ? 'max-[389px]:hidden max-[24.375rem]:hidden' : 'max-[359px]:hidden max-[22.5rem]:hidden',
          compact && 'max-md:hidden',
        )}
      >
        {COPY.nowNext.name}
      </span>
    </Link>
  );
}
