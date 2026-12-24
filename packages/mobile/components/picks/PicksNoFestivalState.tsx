import { useRouter } from 'expo-router';
import { festivalLoadState } from '@festie/shared/utils';
import { COPY } from '@festie/shared/constants';
import { useFestivalDataStore } from '@festie/shared/stores';
import EmptyState from '../EmptyState';
import LoadErrorState from '../LoadErrorState';
import LoadingState from '../LoadingState';
import type { Festival } from '@festie/shared/types';
import { SCHEDULE_HREF } from '../../lib/dayOfRoutes';

interface PicksNoFestivalStateProps {
  currentFestival: Festival | null;
  error: string | null;
  festivals: Festival[];
  isLoading: boolean;
  loadFestivals: () => Promise<void>;
}

export default function PicksNoFestivalState({
  currentFestival,
  error,
  festivals,
  isLoading,
  loadFestivals,
}: PicksNoFestivalStateProps) {
  const router = useRouter();
  const festivalsLoaded = useFestivalDataStore((s) => s.festivalsLoaded);
  const loadState = festivalLoadState({ currentFestival, festivals, isLoading, error, festivalsLoaded });
  return (
loadState === 'error' ? (
  <LoadErrorState
    title={COPY.festivalLoad.errorTitle}
    message={error ?? COPY.festivalLoad.errorBody}
    action={{ label: COPY.festivalLoad.retry, onPress: () => void loadFestivals().catch(() => {}) }}
  />
) : loadState === 'loading' ? (
  <LoadingState compact />
) : (
  <EmptyState
    icon="calendar-outline"
    title={COPY.festivalLoad.noneTitle}
    message="Choose a festival to start saving picks."
    action={{ label: COPY.festivalLoad.noneCta, onPress: () => router.navigate(SCHEDULE_HREF) }}
  />
)
  );
}
