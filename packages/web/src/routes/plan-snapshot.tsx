import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { ExternalLink } from 'lucide-react';
import { api, isApiClientError } from '@festie/shared/services';
import { useAuthStore, useFestivalStore } from '@festie/shared/stores';
import { COPY, PRIORITY_LABELS, SET_SHEET_COPY, planBLine, signInTo } from '@festie/shared/constants';
import type { Festival, FestivalDay, FestivalSet, Priority, Stage } from '@festie/shared/types';
import {
  applyPlanImport,
  artistDisplayName,
  byStartTime,
  decodePlanSnapshot,
  formatDayChip,
  formatTime,
  fromPickPriority,
  previewPlanImport,
  type PlanSnapshot,
} from '@festie/shared/utils';
import { useToast } from '../lib/toastContext';
import { ArtistNameButton } from '../components/features/ArtistName';
import EmptyState from '../components/ui/EmptyState';
import Skeleton from '../components/ui/Skeleton';

/** Shape returned by GET /festivals/:id (after envelope unwrap). */
interface FestivalDetailResponse extends Festival {
  stages: Stage[];
  days: (FestivalDay & { label?: string; sets: FestivalSet[] })[];
}

type LoadState = 'loading' | 'ready' | 'offline' | 'error' | 'gone';

interface Row {
  key: string;
  artist: string;
  time: string;
  stage: string;
  priority: string;
}

// The hash waits here (this tab only) while a signed-out visitor signs in, and /p reads it back. It never goes
// into the sign-in return path: that is a query string, which reaches the server and its logs. Every sign-in
// link on /p returns to plain /p, so the stash is written when the page opens, not when one link is tapped.
const PENDING_PLAN_KEY = 'fk.pendingPlanSnapshot';

function readHash(): string {
  const fromUrl = window.location.hash.slice(1);
  if (fromUrl) return fromUrl;
  try {
    return sessionStorage.getItem(PENDING_PLAN_KEY) ?? '';
  } catch {
    return ''; // sessionStorage unavailable: the visitor opens the link again
  }
}

const BUTTON =
  'inline-flex items-center justify-center min-h-11 px-6 rounded-xl text-[length:var(--font-size-14)] font-semibold no-underline';
const PRIMARY = `${BUTTON} bg-accent-aqua text-[var(--text-on-light-accent)]`;
// Same classes as ui/Button secondary: aqua/70 border, so a link and a button look alike.
const SECONDARY = `${BUTTON} border border-accent-aqua/70 text-text-primary hover:border-accent-aqua focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua`;

/** Add-to-my-plan for a signed-in viewer, or a sign-in prompt that returns to this same link. Nothing is written until Add. */
function ImportPlan({ snapshot }: { snapshot: PlanSnapshot }) {
  const { toast, toastUndo, toastError } = useToast();
  const user = useAuthStore((s) => s.user);
  const currentFestivalId = useFestivalStore((s) => s.currentFestivalId);
  const storeProfile = useFestivalStore((s) => s.currentProfile);
  const sets = useFestivalStore((s) => s.sets);
  // Selecting a festival sets its id at once, but the sets and the profile still belong to the previous festival until the fetch ends.
  const isLoading = useFestivalStore((s) => s.isLoading);
  const loadFailed = useFestivalStore((s) => !!s.error);
  const currentProfile = storeProfile?.festivalId === snapshot.festivalId ? storeProfile : null;
  const [busy, setBusy] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [joining, setJoining] = useState(false);
  const [added, setAdded] = useState(0);
  // The Add button unmounts after a successful add, so focus moves to this status line.
  const addedRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (added > 0) addedRef.current?.focus();
  }, [added]);
  // Switch and Try again unmount when the load starts, so focus moves to the loading status that replaces them.
  const loadingRef = useRef<HTMLParagraphElement>(null);
  const focusLoading = useRef(false);
  useEffect(() => {
    if (!focusLoading.current || !isLoading) return;
    focusLoading.current = false;
    loadingRef.current?.focus();
  }, [isLoading]);

  const preview = useMemo(
    () =>
      previewPlanImport(snapshot, {
        currentFestivalId,
        picks: currentProfile?.picks as Record<string, Priority> | undefined,
        setIds: new Set(sets.map((set) => set.id)),
      }),
    [snapshot, currentFestivalId, currentProfile, sets],
  );

  const join = async () => {
    if (joining) return;
    focusLoading.current = true;
    setJoining(true);
    try {
      await useFestivalStore.getState().joinFestival(snapshot.festivalId);
    } catch (err) {
      toastError(err, SET_SHEET_COPY.join.failure);
    } finally {
      focusLoading.current = false;
      setJoining(false);
    }
  };

  const add = async () => {
    if (busy || preview.toAdd.length === 0) return;
    setBusy(true);
    try {
      const count = await applyPlanImport(preview, (ids, priority) => useFestivalStore.getState().bulkSavePicks(ids, priority));
      setAdded(count);
      toastUndo(`Added ${count} ${count === 1 ? 'pick' : 'picks'} to your picks.`, () => {
        void useFestivalStore
          .getState()
          .restorePicks(preview.previous)
          .then(() => {
            setAdded(0);
            toast('Undone. Your picks are back to how they were.', 'success');
          })
          .catch((err: unknown) => toastError(err, "Couldn't undo. Try again."));
      });
    } catch (err) {
      toastError(err, "Couldn't add the picks. Try again.");
    } finally {
      setBusy(false);
    }
  };

  let body: React.ReactNode;
  if (!user) {
    body = (
      <>
        <p className="text-[length:var(--font-size-14)] text-text-primary">{signInTo('add these picks')}</p>
        <div className="flex gap-2 flex-wrap">
          <Link to="/login" search={{ next: '/p' }} className={PRIMARY}>
            {COPY.auth.signIn}
          </Link>
          <Link to="/register" search={{ next: '/p' }} className={SECONDARY}>
            {COPY.auth.createAccount}
          </Link>
        </div>
      </>
    );
  } else if (currentFestivalId !== snapshot.festivalId) {
    body = (
      <>
        <p className="text-[length:var(--font-size-14)] text-text-primary">These picks are for {snapshot.festivalName}.</p>
        <button
          type="button"
          aria-disabled={switching}
          aria-busy={switching}
          className={`${PRIMARY} aria-disabled:opacity-50`}
          onClick={() => {
            if (switching) return;
            focusLoading.current = true;
            setSwitching(true);
            void (async () => {
              try {
                await useFestivalStore.getState().selectFestival(snapshot.festivalId);
              } finally {
                focusLoading.current = false;
                setSwitching(false);
              }
            })();
          }}
        >
          {switching ? 'Switching…' : `Switch to ${snapshot.festivalName}`}
        </button>
      </>
    );
  } else if (isLoading) {
    body = (
      <p ref={loadingRef} tabIndex={-1} data-focus-sink role="status" className="text-[length:var(--font-size-14)] text-text-secondary">
        Loading your picks…
      </p>
    );
  } else if (!currentProfile && loadFailed) {
    body = (
      <>
        <p className="text-[length:var(--font-size-14)] text-text-primary">Couldn&apos;t load your picks. Check your connection, then try again.</p>
        <button
          type="button"
          className={PRIMARY}
          onClick={() => {
            focusLoading.current = true;
            void useFestivalStore.getState().selectFestival(snapshot.festivalId);
          }}
        >
          Try again
        </button>
      </>
    );
  } else if (!currentProfile) {
    body = (
      <>
        <p className="text-[length:var(--font-size-14)] text-text-primary">
          You haven&apos;t joined {snapshot.festivalName} yet. Join it to add these picks.
        </p>
        <button
          type="button"
          aria-disabled={joining}
          aria-busy={joining}
          className={`${PRIMARY} aria-disabled:opacity-50`}
          onClick={join}
        >
          {joining ? SET_SHEET_COPY.join.busy : SET_SHEET_COPY.join.cta}
        </button>
      </>
    );
  } else if (added > 0) {
    body = (
      <>
        <p ref={addedRef} tabIndex={-1} data-focus-sink role="status" className="text-[length:var(--font-size-14)] text-text-primary">
          {`Added ${added} ${added === 1 ? 'pick' : 'picks'} to your picks.`}
        </p>
        <Link to="/picks" className={PRIMARY}>
          View my picks
        </Link>
      </>
    );
  } else if (preview.toAdd.length === 0) {
    body = (
      <p className="text-[length:var(--font-size-14)] text-text-primary">
        {snapshot.picks.length === 0
          ? snapshot.meetingPoint
            ? 'This code has a meeting point and no picks.'
            : 'This code has no picks yet.'
          : 'You already have all of these picks.'}
      </p>
    );
  } else {
    body = (
      <>
        <p className="type-label text-text-secondary">
          Nothing changes until you tap Add. A pick you already rated higher stays as it is.
        </p>
        <button type="button" aria-disabled={busy} aria-busy={busy} onClick={add} className={`${PRIMARY} aria-disabled:opacity-50`}>
          {busy ? 'Adding…' : `Add ${preview.toAdd.length} to my picks`}
        </button>
      </>
    );
  }
  return (
    <section aria-label="Add to my picks" className="flex flex-col gap-2 items-start">
      {body}
    </section>
  );
}

/**
 * Landing page for a plan QR: festie.us/p#<snapshot>. The snapshot lives in the URL hash so it never reaches
 * the server. Public: anyone can read it. A signed-in viewer may add the picks to their own plan, but only after
 * a tap on Add (see ImportPlan), so opening a friend's code alone never changes the viewer's plan.
 */
export default function PlanSnapshotPage() {
  const [hash, setHash] = useState(readHash);
  const user = useAuthStore((s) => s.user);
  // Pasting another /p link into the same tab only changes the hash; the page must follow it.
  useEffect(() => {
    const onHashChange = () => setHash(readHash());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);
  // A signed-out visitor opening the link keeps the hash for the trip through sign-in. While signed out the stash
  // stays, even when the URL has no hash: the page re-mounts at /login?next=/p and must not delete what it just read.
  // It is dropped once the viewer is signed in. Clearing here, not in readHash, keeps StrictMode's double init safe.
  useEffect(() => {
    try {
      if (user) sessionStorage.removeItem(PENDING_PLAN_KEY);
      else if (window.location.hash) sessionStorage.setItem(PENDING_PLAN_KEY, hash);
    } catch {
      // sessionStorage unavailable: the visitor opens the link again after signing in
    }
  }, [user, hash]);
  // Keyed on the hash so a new plan starts with fresh festival and load state.
  return <PlanSnapshotView key={hash} hash={hash} />;
}

const COLLAPSE_AFTER_DAYS = 2;
// The loading rows match the loaded rows in height and number (capped), so the footer stays put when the lineup arrives.
const SKELETON_ROWS_MAX = 10;

/** A day's own label, else 'Friday, Jul 10' from its date; never a raw ISO date. */
function dayLabel(day: Pick<FestivalDay, 'date' | 'label'>): string {
  const chip = formatDayChip(day);
  return chip.date && !day.label ? `${chip.label}, ${chip.date}` : chip.label;
}

function DayGroup({ group }: { group: { label: string; rows: Row[] } }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId}>
      <h2 id={headingId} className="type-subheading text-text-primary">
        {group.label}
      </h2>
      <ul className="flex flex-col gap-2 mt-2 list-none p-0">
        {group.rows.map((r) => (
          <li key={r.key} className="flex flex-col">
            <span className="text-text-primary font-semibold">
              <ArtistNameButton name={r.artist} />
            </span>
            <span className="type-label text-text-secondary">
              {[r.time, r.stage, r.priority].filter(Boolean).join(' · ')}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function PlanSnapshotView({ hash }: { hash: string }) {
  const decoded = useMemo(() => decodePlanSnapshot(hash), [hash]);
  const snapshot = decoded.ok ? decoded.data : null;
  const [festival, setFestival] = useState<FestivalDetailResponse | null>(null);
  const [state, setState] = useState<LoadState>('loading');
  const [attempt, setAttempt] = useState(0);
  const [showAllDays, setShowAllDays] = useState(false);
  const statusRef = useRef<HTMLDivElement>(null);

  const festivalId = snapshot?.festivalId;
  useEffect(() => {
    if (!festivalId) return;
    let cancelled = false;
    api
      .get<FestivalDetailResponse>(`/festivals/${encodeURIComponent(festivalId)}`)
      .then((data) => {
        if (cancelled) return;
        setFestival(data);
        setState('ready');
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          if (isApiClientError(err) && err.status === 404) setState('gone');
          else if (isApiClientError(err) && !err.isNetworkError && err.status > 0) setState('error');
          else setState('offline');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [festivalId, attempt]);

  const { groups, missing } = useMemo(() => {
    if (!snapshot || !festival) return { groups: [] as { label: string; rows: Row[] }[], missing: 0 };
    const stageNames = new Map((festival.stages ?? []).map((s) => [s.id, s.name]));
    const priorityBySetId = new Map(snapshot.picks.map((p) => [p.setId, p.priority]));
    const dayGroups: { label: string; rows: Row[] }[] = [];
    let found = 0;
    // Festival day order, then start time: the snapshot itself is ranked by priority.
    for (const day of festival.days ?? []) {
      const rows = (day.sets ?? [])
        .filter((set) => priorityBySetId.has(set.id))
        .sort(byStartTime)
        .map((set) => ({
          key: set.id,
          artist: artistDisplayName(set, festival.b2bSeparator),
          time: set.startTime ? formatTime(set.startTime) : 'TBA',
          stage: set.stageName || stageNames.get(set.stageId) || '',
          priority: PRIORITY_LABELS[fromPickPriority(priorityBySetId.get(set.id)!)],
        }));
      found += rows.length;
      if (rows.length > 0) dayGroups.push({ label: dayLabel(day), rows });
    }
    return { groups: dayGroups, missing: snapshot.picks.length - found };
  }, [snapshot, festival]);

  // After Try again the button is replaced by the loading status, so move focus there.
  useEffect(() => {
    if (attempt > 0 && state === 'loading') statusRef.current?.focus();
  }, [attempt, state]);

  const festivalName = festival?.name ?? snapshot?.festivalName;
  useEffect(() => {
    if (festivalName) document.title = `${festivalName} picks · Festie`;
    else if (!snapshot) document.title = "Code can't be read · Festie";
    else document.title = 'Shared picks · Festie';
  }, [festivalName, snapshot]);

  if (!snapshot) {
    return (
      <div data-testid="plan-snapshot-error">
        <EmptyState
          illustration="notFound"
          headingLevel={1}
          title="This code can't be read"
          description="Ask your friend to show the QR again."
          className="py-12"
        />
        <div className="flex justify-center">
          <Link to="/" className={PRIMARY}>
            Start your own picks
          </Link>
        </div>
      </div>
    );
  }

  // Long plans collapse past the first two days; the Add button sits above the day lists.
  const visibleGroups = showAllDays ? groups : groups.slice(0, COLLAPSE_AFTER_DAYS);
  const hiddenGroups = showAllDays ? [] : groups.slice(COLLAPSE_AFTER_DAYS);
  const hiddenSetCount = hiddenGroups.reduce((n, g) => n + g.rows.length, 0);

  // Once the lineup loads, count only the sets still in it, so the header matches the rows and the footer line.
  const count = snapshot.picks.length - (state === 'ready' ? missing : 0);
  const mp = snapshot.meetingPoint;
  const planB = 'planB' in snapshot ? snapshot.planB : undefined;

  return (
    <div className="flex flex-col gap-4 px-6 py-8 max-w-[640px] mx-auto" data-testid="plan-snapshot">
      <header>
        <h1 className="type-heading text-text-primary">{festival?.name ?? snapshot.festivalName}</h1>
        <p className="text-[length:var(--font-size-14)] text-text-secondary">
          {state === 'loading' || state === 'gone' || (count === 0 && !mp)
            ? "A friend's picks"
            : count === 0
              ? "A friend's meeting point"
              : `A friend's picks · ${count} ${count === 1 ? 'set' : 'sets'}`}
        </p>
      </header>

      {mp && (
        <p className="text-[length:var(--font-size-14)] text-text-primary">
          <a
            href={`https://www.google.com/maps/search/?api=1&query=${mp.lat},${mp.lng}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 min-w-0 items-center break-words underline"
          >
            Meet at {mp.label}
            <ExternalLink className="ml-1.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="sr-only">, opens in a new tab</span>
          </a>
        </p>
      )}

      {planB && <p className="text-[length:var(--font-size-14)] text-text-primary break-words">{planBLine(planB)}</p>}

      {state !== 'gone' && <ImportPlan snapshot={snapshot} />}

      {state === 'loading' && (
        <div ref={statusRef} tabIndex={-1} data-focus-sink role="status" className="flex flex-col gap-3" data-testid="plan-snapshot-loading">
          <span className="sr-only">Loading the lineup…</span>
          <div aria-hidden="true">
            <Skeleton className="h-7 w-1/3" />
            <div className="flex flex-col gap-2 mt-2">
              {Array.from({ length: Math.min(snapshot.picks.length, SKELETON_ROWS_MAX) }, (_, n) => (
                <div key={n} className="flex h-[45px] flex-col justify-center gap-1.5">
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {(state === 'offline' || state === 'error') && (
        <div className="flex flex-col gap-2 items-start">
          <p role="alert" className="text-[length:var(--font-size-14)] text-text-secondary">
            {state === 'offline' ? 'Connect to the internet to see set names and times.' : 'Something went wrong on our side. Try again.'}
          </p>
          <button
            type="button"
            className={SECONDARY}
            onClick={() => {
              setState('loading');
              setAttempt((n) => n + 1);
            }}
          >
            Try again
          </button>
        </div>
      )}

      {state === 'gone' && (
        <div className="flex flex-col gap-2 items-start">
          <p role="alert" className="text-[length:var(--font-size-14)] text-text-secondary">
            This festival is no longer available.
          </p>
          <Link to="/" className={PRIMARY}>
            Start your own picks
          </Link>
        </div>
      )}

      {visibleGroups.map((g) => (
        <DayGroup key={g.label} group={g} />
      ))}

      {groups.length > COLLAPSE_AFTER_DAYS && (
        <button
          type="button"
          aria-expanded={showAllDays}
          className={`${SECONDARY} self-start`}
          onClick={() => setShowAllDays((v) => !v)}
        >
          {showAllDays
            ? 'Show fewer days'
            : `Show ${hiddenGroups.length} more ${hiddenGroups.length === 1 ? 'day' : 'days'} (${hiddenSetCount} ${hiddenSetCount === 1 ? 'set' : 'sets'})`}
        </button>
      )}

      {missing > 0 && (
        <p className="type-label text-text-secondary">
          {missing} {missing === 1 ? 'pick is' : 'picks are'} no longer in the lineup.
        </p>
      )}

      <div className="flex flex-col gap-2 pt-2">
        {state !== 'gone' && (
          <Link to="/" className={PRIMARY}>
            Start your own picks
          </Link>
        )}
        <p className="type-label text-text-secondary">
          Have Festie? Open {COPY.picks.share} › Scan QR and scan the code instead.
        </p>
      </div>
    </div>
  );
}
