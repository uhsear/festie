import React, { useRef } from 'react';
import { Users, MapPin, CalendarClock, Banknote } from 'lucide-react';
import { CREW_TABS, crewCopy, type CrewTabKey } from '@festie/shared/utils';
import { useAnswerFirst } from '@/hooks/useAnswerFirst';
import { useGlide } from '@/hooks/useGlide';
import { useHaptics } from '@/hooks/useHaptics';
import { useRovingTabs } from '@/hooks/useRovingTabs';
import { cn } from '@/lib/utils';
import CountBadge from '@/components/ui/CountBadge';

// The breakpoints are in rem so they follow the reader's text size as well as the screen width.
const TAB_ICONS: Record<CrewTabKey, React.ReactNode> = {
  find: <MapPin className="w-4 h-4 shrink-0 max-[22.4rem]:hidden" aria-hidden="true" />,
  members: <Users className="w-4 h-4 shrink-0 max-[22.4rem]:hidden" aria-hidden="true" />,
  plan: <CalendarClock className="w-4 h-4 shrink-0 max-[22.4rem]:hidden" aria-hidden="true" />,
  money: <Banknote className="w-4 h-4 shrink-0 max-[22.4rem]:hidden" aria-hidden="true" />,
};

interface CrewTabBarProps {
  activeTab: CrewTabKey;
  onTabChange: (tab: CrewTabKey) => void;
  /**
   * Per-tab badge content rendered after the label. A number renders a small
   * count pill; `true` renders a dot indicator. Falsy values render nothing.
   */
  badges?: Partial<Record<CrewTabKey, number | boolean>>;
}

export default function CrewTabBar({ activeTab, onTabChange, badges }: CrewTabBarProps) {
  const tablistRef = useRef<HTMLDivElement>(null);
  useRovingTabs(tablistRef);
  const { shown, answer } = useAnswerFirst(activeTab);
  useGlide(tablistRef, shown);
  const { select } = useHaptics();
  return (
    <div ref={tablistRef} className="relative isolate grid grid-cols-4 max-[17rem]:grid-cols-2 gap-1 min-w-0 w-full" role="tablist" aria-label="Crew tabs">
      <span className="glide-thumb bg-accent-aqua/15 border border-accent-aqua/30" aria-hidden="true" />
      {CREW_TABS.map((t) => (
        <button
          key={t.key}
          role="tab"
          aria-selected={activeTab === t.key}
          id={`crew-tab-${t.key}`}
          aria-controls="crew-tab-panel"
          data-glide-on={shown === t.key ? '' : undefined}
          onClick={() => {
            if (t.key !== shown) select();
            answer(t.key, () => onTabChange(t.key));
          }}
          className={cn(
            'min-w-0 justify-center px-1.5 py-1.5 min-h-11 rounded-md flex items-center gap-1 text-xs font-medium whitespace-nowrap',
            'transition-[scale] duration-(--duration-med) motion-reduce:!transition-none ease-out press-scale',
            shown === t.key
              ? 'bg-accent-aqua/15 text-accent-aqua border border-accent-aqua/30'
              : 'bg-bg-card text-text-secondary border border-border hover:border-border-light',
          )}
        >
          {TAB_ICONS[t.key]}
          {t.label}
          {(() => {
            const badge = badges?.[t.key];
            if (typeof badge === 'number' && badge > 0) {
              return (
                <>
                  <CountBadge className="ml-0.5 shrink-0" aria-hidden="true">
                    {badge}
                  </CountBadge>
                  <span className="sr-only">{crewCopy.tabBadgeOpen(badge)}</span>
                </>
              );
            }
            if (badge === true) {
              return (
                <>
                  <span className="ml-0.5 w-1.5 h-1.5 shrink-0 rounded-full bg-accent-aqua" aria-hidden="true" />
                  <span className="sr-only">{crewCopy.tabBadgeAttention}</span>
                </>
              );
            }
            return null;
          })()}
        </button>
      ))}
    </div>
  );
}
