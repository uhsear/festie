import { useFestivalStore } from '@festie/shared/stores';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { COPY } from '@festie/shared/constants';
import { pickDefaultFestival } from '@festie/shared/utils';
import EmptyState from '../ui/EmptyState';

/** Festival-list load failure with a retry; the store already holds the message, so rejections are ignored. */
export default function FestivalLoadError({ headingLevel }: { headingLevel?: 1 | 2 | 3 }) {
  const error = useFestivalStore((s) => s.error);
  const offlineMode = useUIStore((s) => s.offlineMode);
  const loadFestivals = useFestivalStore((s) => s.loadFestivals);
  const selectFestival = useFestivalStore((s) => s.selectFestival);

  const retry = async () => {
    try {
      await loadFestivals();
      const { festivals, currentFestival } = useFestivalStore.getState();
      const first = pickDefaultFestival(festivals);
      if (!currentFestival && first) await selectFestival(first.id);
    } catch {
      // The store set the message this screen shows.
    }
  };

  return (
    <EmptyState
      illustration={offlineMode ? 'offline' : 'loadError'}
      headingLevel={headingLevel}
      title={offlineMode ? COPY.festivalLoad.offlineTitle : COPY.festivalLoad.errorTitle}
      description={offlineMode ? COPY.festivalLoad.offlineBody : (error ?? COPY.festivalLoad.errorBody)}
      cta={{ label: COPY.festivalLoad.retry, onClick: retry }}
    />
  );
}
