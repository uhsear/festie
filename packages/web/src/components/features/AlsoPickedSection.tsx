import { useFestivalStore } from '@festie/shared/stores';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { useAlsoPicked, useFestival } from '@festie/shared/hooks';
import { DISCOVER_COPY } from '@festie/shared/constants';
import { artistDisplayName, dayRowLabel, formatTime } from '@festie/shared/utils';
import { dayOfStart } from '@festie/shared/utils/calendarDays';
import type { FestivalSet } from '@festie/shared/types';
import ArtistName, { RowOpenButton } from './ArtistName';
import SectionLabel from './SectionLabel';

/** "People who picked this also picked": hidden until the API returns sets. */
export default function AlsoPickedSection({ set }: { set: FestivalSet }) {
  const festivalId = useFestivalStore((s) => s.currentFestival?.id);
  const days = useFestivalStore((s) => s.days);
  const b2bSeparator = useFestivalStore((s) => s.currentFestival?.b2bSeparator);
  const { getStageName } = useFestival();
  const setDetailSet = useUIStore((s) => s.setDetailSet);
  const { sets, status } = useAlsoPicked(festivalId, set.id);

  if (status !== 'ready' || sets.length === 0) return null;
  return (
    <section aria-labelledby="also-picked-heading">
      <SectionLabel id="also-picked-heading" className="mt-2">
        {DISCOVER_COPY.alsoPicked.heading}
      </SectionLabel>
      <ul className="space-y-1">
        {sets.map((s) => {
          const day = days[s.dayIndex ?? -1];
          const detail = [
            day ? dayRowLabel(dayOfStart(day, s.startTime)) : '',
            s.startTime ? formatTime(s.startTime) : '',
            getStageName(s.stageId) ?? '',
          ]
            .filter(Boolean)
            .join(' · ');
          return (
            <li key={s.id}>
              <div className="relative w-full min-h-[44px] rounded-lg px-3 py-2 text-left hover:bg-bg-input">
                <RowOpenButton label={detail ? `${artistDisplayName(s, b2bSeparator)}, ${detail}` : artistDisplayName(s, b2bSeparator)} onClick={() => setDetailSet(s)} />
                <span className="block text-sm font-semibold text-text-primary [overflow-wrap:anywhere]">
                  <ArtistName set={s} />
                </span>
                {detail && <span className="block text-xs text-text-muted [overflow-wrap:anywhere]">{detail}</span>}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
