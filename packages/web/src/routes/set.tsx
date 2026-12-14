import { useEffect, useRef, useState } from 'react';
import { useParams, useNavigate } from '@tanstack/react-router';
import { useFestivalStore } from '@festie/shared/stores';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { locateSet } from '@festie/shared/services';
import { useToast } from '../lib/toastContext';
import CardsSkeleton from '../components/ui/skeletons/CardsSkeleton';
import Button from '../components/ui/Button';

/**
 * Deep-link target for shareable artist links — festie.us/set/:setId.
 * Resolves which festival the set belongs to, loads that festival if the user
 * isn't already on it, opens the set's detail panel, then drops them on the
 * schedule with the panel open. Public: festival data needs no auth (picks /
 * notes still prompt for login inside the panel). The redirect leaves the URL
 * as `/` so closing the panel behaves like a normal browse.
 */
export default function SetDeepLink() {
  const { setId } = useParams({ from: '/set/$setId' });
  const navigate = useNavigate();
  const { toast } = useToast();
  const ran = useRef(false);
  const [failure, setFailure] = useState<'offline' | 'error' | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    (async () => {
      let found = false;
      let failed: 'offline' | 'error' | null = null;
      try {
        const store = useFestivalStore.getState();
        if (!store.festivals?.length) {
          await store.loadFestivals().catch(() => {});
        }
        let set = useFestivalStore.getState().sets.find((s) => s.id === setId);
        if (!set) {
          const { festivalId } = await locateSet(setId);
          // currentFestivalId is set before the festival arrives, so only a loaded festival can be skipped.
          const st = useFestivalStore.getState();
          const alreadyLoaded = st.currentFestival?.id === festivalId && st.days.length > 0 && !st.isLoading;
          if (festivalId && !alreadyLoaded) {
            await st.selectFestival(festivalId);
          }
          set = useFestivalStore.getState().sets.find((s) => s.id === setId);
        }
        found = Boolean(set);
        if (set) useUIStore.getState().setDetailSet(set);
      } catch (err) {
        // fall through — land on the schedule
        console.warn('set deep link failed', err);
        const e = err as { isNetworkError?: boolean; status?: number } | null;
        // Only a 404 means the set is gone; a 5xx or timeout is transient, so offer a retry.
        if (e?.isNetworkError === true) failed = 'offline';
        else if (e?.status !== 404) failed = 'error';
      } finally {
        if (failed) {
          // Stay on the link so a retry can resolve it.
          setFailure(failed);
        } else {
          if (!found) toast('That set link is no longer available.', 'info');
          navigate({ to: '/', replace: true });
        }
      }
    })();
  }, [setId, navigate, toast, attempt]);

  if (failure) {
    return (
      <div role="alert" className="flex flex-col items-center gap-3 p-8 text-center">
        <p className="text-text-primary">
          {failure === 'offline' ? "You're offline, so this set link can't open yet." : "Couldn't open this set. Try again."}
        </p>
        <Button
          variant="primary"
          onClick={() => {
            ran.current = false;
            setFailure(null);
            setAttempt((n) => n + 1);
          }}
        >
          Try again
        </Button>
      </div>
    );
  }

  return <CardsSkeleton />;
}
