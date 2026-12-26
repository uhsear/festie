import React, { useRef } from 'react';
import { Users, MapPin, CalendarClock, Banknote } from 'lucide-react';
import { CREW_TABS, crewCopy, type CrewTabKey } from '@festie/shared/utils';
import { useAnswerFirst } from '@/hooks/useAnswerFirst';
import { useGlide } from '@/hooks/useGlide';
import { useHaptics } from '@/hooks/useHaptics';
import { useRovingTabs } from '@/hooks/useRovingTabs';
import { cn } from '@/lib/utils';
import CountBadge from '@/components/ui/CountBadge';
import { SEGMENT, SEGMENT_REST, SEGMENT_THUMB, SEGMENT_TRACK } from '@/components/ui/choiceLook';

// The steps count the width of the bar itself, in rem of the page: a screen breakpoint ignores a larger root size.
const TAB_ICONS: Record<CrewTabKey, React.ReactNode> = {
  find: <MapPin className="w-4 h-4 shrink-0 @max-[20.4rem]:hidden" aria-hidden="true" />,
  members: <Users className="w-4 h-4 shrink-0 @max-[20.4rem]:hidden" aria-hidden="true" />,
  plan: <CalendarClock className="w-4 h-4 shrink-0 @max-[20.4rem]:hidden" aria-hidden="true" />,
  money: <Banknote className="w-4 h-4 shrink-0 @max-[20.4rem]:hidden" aria-hidden="true" />,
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
    <div className="@container">
      <div
        ref={tablistRef}
        // Two rows of parts do not fit in a pill, so there the track takes the corner of a card.
        className={cn(SEGMENT_TRACK, 'grid grid-cols-4 @max-[15.5rem]:grid-cols-2 @max-[15.5rem]:rounded-xl min-w-0 w-full')}
        role="tablist"
        aria-label="Crew tabs"
      >
        <span className={SEGMENT_THUMB} aria-hidden="true" />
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
              SEGMENT,
              'min-w-0 gap-1 px-1 whitespace-nowrap @max-[24rem]:text-xs',
              shown === t.key ? 'bg-bg-chosen text-accent-aqua' : SEGMENT_REST,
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
                    <span className="ml-0.5 size-2 shrink-0 rounded-full bg-accent-aqua" aria-hidden="true" />
                    <span className="sr-only">{crewCopy.tabBadgeAttention}</span>
                  </>
                );
              }
              return null;
            })()}
          </button>
        ))}
      </div>
    </div>
  );
}
