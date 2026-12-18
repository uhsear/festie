import { useEffect, useRef, useState } from 'react';
import { useParams, useNavigate } from '@tanstack/react-router';
import { useFestivalStore } from '@festie/shared/stores';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { locateSet } from '@festie/shared/services';
import { SET_SHEET_COPY } from '@festie/shared/constants';
import { classifySetLinkError, pickDefaultFestival } from '@festie/shared/utils';
import { useToast } from '../lib/toastContext';
import { shareFestivalList, shareSelect } from '../hooks/useFestivalLoader';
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
  const ranFor = useRef<string | null>(null);
  const [failure, setFailure] = useState<'offline' | 'error' | null>(null);
  const [attempt, setAttempt] = useState(0);
  const alertRef = useRef<HTMLDivElement>(null);

  // Move focus to the message so a screen reader announces the failure and the Try again button is not lost.
  useEffect(() => {
    if (failure) alertRef.current?.focus();
  }, [failure]);

  // The shell leaves the default festival to this route (see useFestivalLoader), so whichever way the visitor
  // leaves, one is opened if the set's own festival did not open.
  useEffect(
    () => () => {
      const { currentFestivalId, festivals, selectFestival } = useFestivalStore.getState();
      const pick = currentFestivalId ? null : pickDefaultFestival(festivals ?? []);
      if (pick) shareSelect(selectFestival, pick.id).catch((err) => console.warn('Festival select failed', err));
    },
    [],
  );

  useEffect(() => {
    if (ranFor.current === setId) return;
    ranFor.current = setId;
    setFailure(null);
    (async () => {
      let found = false;
      let failed: 'offline' | 'error' | null = null;
      try {
        const store = useFestivalStore.getState();
        if (!store.festivals?.length) {
          await shareFestivalList(store.loadFestivals).catch(() => {});
        }
        let set = useFestivalStore.getState().sets.find((s) => s.id === setId);
        if (!set) {
          const { festivalId } = await locateSet(setId);
          // currentFestivalId is set before the festival arrives, so only a loaded festival can be skipped.
          const st = useFestivalStore.getState();
          const alreadyLoaded = st.currentFestival?.id === festivalId && st.days.length > 0 && !st.isLoading;
          if (festivalId && !alreadyLoaded) {
            await shareSelect(st.selectFestival, festivalId);
          }
          set = useFestivalStore.getState().sets.find((s) => s.id === setId);
        }
        found = Boolean(set);
        if (set) useUIStore.getState().setDetailSet(set);
      } catch (err) {
        // fall through — land on the schedule
        console.warn('set deep link failed', err);
        // Only a 404 means the set is gone; a 5xx or timeout is transient, so offer a retry.
        const kind = classifySetLinkError(err);
        if (kind !== 'gone') failed = kind;
      } finally {
        if (failed) {
          // Stay on the link so a retry can resolve it.
          setFailure(failed);
        } else {
          if (!found) toast(SET_SHEET_COPY.setLink.gone.message, 'info');
          navigate({ to: '/', replace: true });
        }
      }
    })();
  }, [setId, navigate, toast, attempt]);

  if (failure) {
    const offline = failure === 'offline';
    const copy = SET_SHEET_COPY.setLink[failure];
    return (
      <div ref={alertRef} tabIndex={-1} role="alert" className="outline-none">
        <EmptyState
          illustration={offline ? 'offline' : 'loadError'}
          headingLevel={1}
          title={copy.title}
          description={copy.message}
          cta={{
            label: SET_SHEET_COPY.setLink.retry,
            onClick: () => {
              ranFor.current = null;
              setFailure(null);
              setAttempt((n) => n + 1);
            },
          }}
          secondaryCta={{ label: SET_SHEET_COPY.setLink.back, onClick: () => void navigate({ to: '/', replace: true }) }}
        />
      </div>
    );
  }

  return (
    <>
      <h1 className="sr-only">Shared set</h1>
      <p role="status" className="sr-only">Opening this set…</p>
      <CardsSkeleton />
    </>
  );
}
