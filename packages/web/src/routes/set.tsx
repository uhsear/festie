import { useEffect, useRef, useState } from 'react';
import { useParams, useNavigate } from '@tanstack/react-router';
import { useFestivalStore } from '@festie/shared/stores';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { locateSet } from '@festie/shared/services';
import { useToast } from '../lib/toastContext';
import CardsSkeleton from '../components/ui/skeletons/CardsSkeleton';
import EmptyState from '../components/ui/EmptyState';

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
  const alertRef = useRef<HTMLDivElement>(null);

  // Move focus to the message so a screen reader announces the failure and the Try again button is not lost.
  useEffect(() => {
    if (failure) alertRef.current?.focus();
  }, [failure]);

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
    const offline = failure === 'offline';
    return (
      <div ref={alertRef} tabIndex={-1} role={offline ? 'alert' : undefined} className="outline-none">
        <EmptyState
          illustration={offline ? 'offline' : 'loadError'}
          headingLevel={1}
          title={offline ? "You're offline" : "Couldn't open this set"}
          description={offline ? "This set link can't open until you're back online." : 'Something went wrong on our end. Try again in a moment.'}
          cta={{
            label: 'Try again',
            onClick: () => {
              ran.current = false;
              setFailure(null);
              setAttempt((n) => n + 1);
            },
          }}
          secondaryCta={{ label: 'Back to schedule', onClick: () => void navigate({ to: '/', replace: true }) }}
        />
      </div>
    );
  }

  return (
    <>
      <p role="status" className="sr-only">Opening this set…</p>
      <CardsSkeleton />
    </>
  );
}
