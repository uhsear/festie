import React, { useRef, useState } from 'react';
import Button from '../ui/Button';
import Input from '../ui/Input';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { fetchFestivalRatings, rateSet, clearSetRating } from '@festie/shared/services';
import { ratingCaption } from '@festie/shared/constants';
import type { WrapResponse } from '@festie/shared/types';
import { applyRating } from '@festie/shared/utils/caughtRows';
import { useToast } from '../../lib/toastContext';
import { useHaptics } from '../../hooks/useHaptics';
import { RATING_META, RATING_SCALE } from '../../lib/ratingIcon';
import { cn } from '../../lib/utils';
import SetRatingSummary from './SetRatingSummary';

const RATINGS = RATING_SCALE.map((n) => ({ n, ...RATING_META[n]! }));

interface Rating {
  setId: string;
  rating: number;
  note?: string | null;
}

interface Props {
  setId: string;
  festivalId: string;
  /** Fires after a rating saved (not after a removal). */
  onRated?: (rating: number) => void;
  /** Show the one-line memory field once a rating exists. */
  showMemory?: boolean;
  /** Print the caption under the meter. A list prints it once for the page and passes false. */
  showCaption?: boolean;
  /** The ratings of the crowd and the crew under the steps. A list passes false, because it would fetch them per row. */
  showSummary?: boolean;
  /** The artist, when a list shows many rows, so each group names its row. */
  name?: string;
  /** The rating that the list already shows, for when the ratings have not loaded. */
  listed?: number | null;
}

const MEMORY_MAX = 140;

export default function RatingButtons({ setId, festivalId, onRated, showMemory = true, showCaption = true, showSummary = true, name, listed = null }: Props) {
  const { toast, toastError } = useToast();
  const qc = useQueryClient();
  const { select } = useHaptics();
  const [busy, setBusy] = useState(false);
  /** The choice to save, null to remove the rating, undefined when no step is being saved. */
  const wanted = useRef<number | null>(undefined);
  /** A choice made while another one is being saved. The steps show it at once. */
  const [queued, setQueued] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');

  const { data: ratings = [] } = useQuery<Rating[]>({
    queryKey: ['ratings', festivalId],
    queryFn: () => fetchFestivalRatings(festivalId),
    enabled: !!festivalId,
    staleTime: 60_000,
  });

  const currentRating = ratings.find((r) => r.setId === setId);
  const current = queued ?? currentRating?.rating ?? listed;
  const savedNote = currentRating?.note?.trim() || '';

  // The list of what you caught reads its ratings from the wrap data. A refused save puts back the rating that stood there.
  const ratingInWrap = () => {
    const wrap = qc.getQueryData<WrapResponse>(['wrap', festivalId]);
    return [...(wrap?.planned ?? []), ...(wrap?.caughtExtra ?? [])].find((s) => s.setId === setId)?.rating ?? null;
  };
  const putInWrap = (rating: number | null) =>
    qc.setQueryData<WrapResponse>(['wrap', festivalId], (w) => w && applyRating(w, setId, rating));
  // An answer that is on its way holds the old rating. The first load of the wrap goes on, because nothing would start it again.
  const stopLoading = () =>
    Promise.all([
      qc.cancelQueries({ queryKey: ['ratings', festivalId] }),
      qc.cancelQueries({ queryKey: ['wrap', festivalId], predicate: (q) => q.state.data !== undefined }),
    ]);

  // The api layer queues these offline (/ratings/:setId is offline-eligible). The
  // deterministic clientId collapses repeated toggles of one set into one replayed call.
  // TanStack Query's optimistic cache update applies instantly either way.
  const rate = useMutation({
    mutationFn: ({ rating, note }: { rating: number; note?: string }) =>
      rateSet(setId, rating, note),
    onMutate: async ({ rating, note }) => {
      // Optimistic: update the ratings query cache so the UI responds instantly.
      await stopLoading();
      const prev = qc.getQueryData<Rating[]>(['ratings', festivalId]) || [];
      const kept = prev.find((r) => r.setId === setId)?.note ?? null;
      const next = [...prev.filter((r) => r.setId !== setId), { setId, rating, note: note ?? kept }];
      qc.setQueryData(['ratings', festivalId], next);
      const wrapRating = ratingInWrap();
      putInWrap(rating);
      return { prev, wrapRating };
    },
    onError: (e, _vars, ctx) => {
      if (ctx) {
        qc.setQueryData(['ratings', festivalId], ctx.prev);
        putInWrap(ctx.wrapRating);
      }
      toastError(e, "Couldn't save your rating. Try again.");
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['ratings', festivalId] }),
  });

  const remove = useMutation({
    mutationFn: () => clearSetRating(setId),
    onMutate: async () => {
      await stopLoading();
      const prev = qc.getQueryData<Rating[]>(['ratings', festivalId]) || [];
      qc.setQueryData(
        ['ratings', festivalId],
        prev.filter((r) => r.setId !== setId),
      );
      const wrapRating = ratingInWrap();
      putInWrap(null);
      return { prev, wrapRating };
    },
    onError: (e, _vars, ctx) => {
      if (ctx) {
        qc.setQueryData(['ratings', festivalId], ctx.prev);
        putInWrap(ctx.wrapRating);
      }
      toastError(e, "Couldn't remove your rating. Try again.");
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['ratings', festivalId] }),
  });

  const handleClick = async (n: number) => {
    // One save at a time, and the last choice wins: it goes out after the one that is running.
    if (wanted.current !== undefined) {
      select();
      wanted.current = n;
      setQueued(n);
      return;
    }
    if (busy) return;
    select();
    wanted.current = current === n ? null : n;
    setBusy(true);
    try {
      let saved: number | null | undefined;
      while (saved !== wanted.current) {
        saved = wanted.current;
        await (saved == null ? remove.mutateAsync() : rate.mutateAsync({ rating: saved }));
      }
      if (saved != null) onRated?.(saved);
    } catch {
      // onError already toasted and rolled back.
    } finally {
      wanted.current = undefined;
      setQueued(null);
      setBusy(false);
    }
  };

  const saveMemory = async () => {
    if (busy || current === null) return;
    setBusy(true);
    try {
      await rate.mutateAsync({ rating: current, note: draft.trim() });
      setEditing(false);
      toast('Memory saved', 'success');
    } catch {
      // onError already toasted and rolled back; keep the draft open for a retry.
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div
        className="mx-auto flex w-full max-w-[360px] flex-wrap gap-[8px]"
        role="group"
        aria-busy={busy || undefined}
        aria-label={name ? `Rate ${name}` : 'Rate this set'}
      >
        {RATINGS.map((r) => {
          const active = current === r.n;
          const filled = current !== null && r.n < current;
          return (
            <button
              key={r.n}
              type="button"
              aria-pressed={active}
              aria-label={`${r.label} (${r.n} of 5)`}
              data-step-state={active ? 'active' : filled ? 'filled' : 'empty'}
              onClick={() => handleClick(r.n)}
              className={cn(
                'flex min-h-15 min-w-[44px] flex-1 flex-col items-center justify-center gap-1 rounded cursor-pointer',
                // At large text the width and the gap stay, and the words stop growing where the longest one fills its step.
                'text-[length:min(0.75rem,4vw)] font-semibold',
                'transition-[background-color,color,scale] duration-(--duration-med) ease-(--ease-out) press-scale',
                'focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2',
                active && 'bg-accent-aqua text-[var(--text-on-light-accent)] font-bold',
                filled && 'bg-bg-chosen text-text-chosen',
                !active && !filled && 'bg-[var(--color-overlay-3)] text-text-secondary hover:bg-[var(--color-overlay-5)]',
              )}
            >
              <r.Icon className="w-5 h-5" aria-hidden="true" />
              {/* Every step has its word, because the scale mixes thumbs and faces. */}
              <span aria-hidden="true" className="min-h-4">
                {r.label}
              </span>
            </button>
          );
        })}
      </div>
      {showCaption && (
        <p
          aria-hidden="true"
          className={cn(
            'mt-2 text-center text-sm',
            current != null ? 'text-text-primary' : 'text-text-secondary',
          )}
        >
          {ratingCaption(current)}
        </p>
      )}
      {showMemory && current !== null && (
        <div className="mt-2 text-center text-sm">
          {editing ? (
            <div className="flex flex-col gap-2">
              <Input
                value={draft}
                maxLength={MEMORY_MAX}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="What do you want to remember?"
                aria-label="Memory"
              />
              <div className="flex justify-center gap-2">
                <Button disabled={busy} onClick={saveMemory}>
                  Save
                </Button>
                <Button type="button" variant="quiet" onClick={() => setEditing(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-center gap-2">
              {savedNote && <span className="text-text-primary italic">“{savedNote}”</span>}
              <Button
                type="button"
                variant="quiet"
                onClick={() => {
                  setDraft(savedNote);
                  setEditing(true);
                }}
              >
                {savedNote ? 'Edit' : 'Add a memory'}
              </Button>
            </div>
          )}
        </div>
      )}
      {showSummary && <SetRatingSummary setId={setId} festivalId={festivalId} />}
    </div>
  );
}
