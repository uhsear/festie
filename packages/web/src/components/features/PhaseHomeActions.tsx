import type { ReactNode } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { MapPin, Sparkles, Users, Wallet, X, type LucideIcon } from 'lucide-react';
import type { HomeAction, HomeActionKey } from '@festie/shared/utils';
import { CONCEPT_ICON } from '../../lib/conceptIcons';
import { cn } from '../../lib/utils';
import ScrollRow from '../ui/ScrollRow';

type RoutePath = '/crew' | '/wrap';

const LINKS: Partial<Record<HomeActionKey, { Icon: LucideIcon; to: RoutePath; search?: { tab: 'money' } }>> = {
  crew: { Icon: Users, to: '/crew' },
  find: { Icon: MapPin, to: '/crew' },
  wrap: { Icon: Sparkles, to: '/wrap' },
  settle: { Icon: Wallet, to: '/crew', search: { tab: 'money' } },
};

interface PhaseHomeActionsProps {
  actions: HomeAction[];
  onDismiss?: () => void;
  /** Rides the same scrolling row, so one more chip does not cost a row of its own. */
  trailing?: ReactNode;
}

/**
 * Next-step band above the schedule cards. The list comes from shared
 * `getHomeActions` (picks and crew before the festival, finding the crew during
 * it, wrap and settle-up after). A `link` is a button that navigates; a `hint`
 * is plain text. The caller renders nothing when the list is empty.
 */
export default function PhaseHomeActions({ actions, onDismiss, trailing }: PhaseHomeActionsProps) {
  const navigate = useNavigate();

  return (
    <section className="min-w-0 max-sm:basis-full sm:flex-[0_1_auto]" aria-label="Next steps">
      <div className="flex items-center gap-[var(--space-2)]">
        {/* The padding and matching margin keep the scroller from clipping the chips' focus outlines. */}
        <ScrollRow label="Shortcuts" className="flex-1" trackClassName="flex gap-[var(--space-2)] p-1 -m-1 *:shrink-0">
          {actions.map((a) => {
            const link = a.kind === 'link' ? LINKS[a.key] : undefined;
            if (!link) {
              return (
                <span
                  key={a.key}
                  data-testid={`phase-action-${a.key}`}
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-1 text-xs font-medium text-text-secondary"
                >
                  <CONCEPT_ICON.picks className="w-4 h-4" aria-hidden="true" />
                  {a.label}
                </span>
              );
            }
            const { Icon, ...target } = link;
            return (
              <button
                key={a.key}
                type="button"
                data-testid={`phase-action-${a.key}`}
                onClick={() => navigate(target)}
                aria-label={a.a11y}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-xs font-semibold',
                  'min-h-[44px] cursor-pointer border-2 transition-colors duration-(--duration-med)',
                  'focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2',
                  'border-accent-aqua bg-[var(--color-aqua-a08)] text-accent-aqua',
                )}
              >
                <Icon className="w-4 h-4" aria-hidden="true" />
                {a.label}
              </button>
            );
          })}
          {trailing}
        </ScrollRow>
        {/* On a phone the 44px target reaches 12px into the page gutter, so a shortcut and the offline chip still fit beside it at 390, and 4px into the gap so one shortcut fits at 375. */}
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Hide these shortcuts"
            className="inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center max-sm:-ml-1 max-sm:-mr-3 cursor-pointer text-text-muted hover:text-text-primary focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>
    </section>
  );
}
