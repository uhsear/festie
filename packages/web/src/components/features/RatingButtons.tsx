import React, { useState } from 'react';
import Button from '../ui/Button';
import Input from '../ui/Input';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { fetchFestivalRatings, rateSet, clearSetRating } from '@festie/shared/services';
import { ratingCaption } from '@festie/shared/constants';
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
  /** Compact (smaller buttons) for use inside set cards; default full-size. */
  compact?: boolean;
  /** Fires after a rating saved (not after a removal). */
  onRated?: (rating: number) => void;
  /** Show the one-line memory field once a rating exists. */
  showMemory?: boolean;
  /** Print the caption under the meter. A list prints it once for the page and passes false. */
  showCaption?: boolean;
  /** The artist, when a list shows many rows, so each group names its row. */
  name?: string;
}

const MEMORY_MAX = 140;

export default function RatingButtons({ setId, festivalId, compact = false, onRated, showMemory = true, showCaption = true, name }: Props) {
  const { toast, toastError } = useToast();
  const qc = useQueryClient();
  const { select } = useHaptics();
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');

  const { data: ratings = [] } = useQuery<Rating[]>({
    queryKey: ['ratings', festivalId],
    queryFn: () => fetchFestivalRatings(festivalId),
    enabled: !!festivalId,
    staleTime: 60_000,
  });

  const currentRating = ratings.find((r) => r.setId === setId);
  const current = currentRating?.rating ?? null;
  const savedNote = currentRating?.note?.trim() || '';

  // The api layer queues these offline (/ratings/:setId is offline-eligible). The
  // deterministic clientId collapses repeated toggles of one set into one replayed call.
  // TanStack Query's optimistic cache update applies instantly either way.
  const rate = useMutation({
    mutationFn: ({ rating, note }: { rating: number; note?: string }) =>
      rateSet(setId, rating, note),
    onMutate: async ({ rating, note }) => {
      // Optimistic: update the ratings query cache so the UI responds instantly.
      await qc.cancelQueries({ queryKey: ['ratings', festivalId] });
      const prev = qc.getQueryData<Rating[]>(['ratings', festivalId]) || [];
      const kept = prev.find((r) => r.setId === setId)?.note ?? null;
      const next = [...prev.filter((r) => r.setId !== setId), { setId, rating, note: note ?? kept }];
      qc.setQueryData(['ratings', festivalId], next);
      return { prev };
    },
    onError: (e, _vars, ctx) => {
      if (ctx?.prev) qc.setQueryData(['ratings', festivalId], ctx.prev);
      toastError(e, "Couldn't save your rating. Try again.");
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['ratings', festivalId] }),
  });

  const remove = useMutation({
    mutationFn: () => clearSetRating(setId),
    onMutate: async () => {
      await qc.cancelQueries({ queryKey: ['ratings', festivalId] });
      const prev = qc.getQueryData<Rating[]>(['ratings', festivalId]) || [];
      qc.setQueryData(
        ['ratings', festivalId],
        prev.filter((r) => r.setId !== setId),
      );
      return { prev };
    },
    onError: (e, _vars, ctx) => {
      if (ctx?.prev) qc.setQueryData(['ratings', festivalId], ctx.prev);
      toastError(e, "Couldn't remove your rating. Try again.");
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['ratings', festivalId] }),
  });

  const handleClick = async (n: number) => {
    if (busy) return;
    setBusy(true);
    try {
      select();
      if (current === n) {
        await remove.mutateAsync();
      } else {
        await rate.mutateAsync({ rating: n });
        onRated?.(n);
      }
    } finally {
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
        className="mx-auto flex w-full max-w-[360px] gap-[8px]"
        role="group"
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
              aria-disabled={busy || undefined}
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
              {/* Full size names every step, because the scale mixes thumbs and faces. A compact list row names only
                  the active step (DP-40). */}
              <span aria-hidden="true" className="min-h-4">
                {active || !compact ? r.label : ''}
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
                <Button size="sm" disabled={busy} onClick={saveMemory}>
                  Save
                </Button>
                <Button type="button" variant="utility" onClick={() => setEditing(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-center gap-2">
              {savedNote && <span className="text-text-primary italic">“{savedNote}”</span>}
              <Button
                type="button"
                variant="utility"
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
      {!compact && <SetRatingSummary setId={setId} festivalId={festivalId} />}
    </div>
  );
}
