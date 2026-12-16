import { mapErrorToUserMessage } from '@festie/shared/services/api';
import React, { useEffect, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { fetchFestivalPreview } from '@festie/shared/services/admin';
import { resolveStageColor } from '@festie/shared/utils';
import Button from '../ui/Button';
import LoadingState from '../ui/LoadingState';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';

type Preview = Awaited<ReturnType<typeof fetchFestivalPreview>>;

const colorFor = (color: string | undefined) => resolveStageColor(color, 'var(--color-text-muted)');

/** Read-only view of what attendees see. Never touches the admin's own festival selection. */
export default function AdminFestivalPreview({ festivalId, scope = 'admin' }: { festivalId: string; scope?: 'admin' | 'manage' }) {
  const navigate = useNavigate();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dayIndex, setDayIndex] = useState(0);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setPreview(null);
    setError(null);
    setDayIndex(0);
    fetchFestivalPreview(festivalId, scope)
      .then((p) => !cancelled && setPreview(p))
      .catch((err: unknown) => {
        if (!cancelled) setError(mapErrorToUserMessage(err, "Couldn't load the preview. Try again."));
      });
    return () => {
      cancelled = true;
    };
  }, [festivalId, scope, attempt]);

  const back = (
    <Button
      type="button"
      variant="secondary"
      onClick={() => (scope === 'manage' ? navigate({ to: '/manage' }) : navigate({ to: '/admin', search: { tab: 'festivals' } }))}
      className="min-h-11"
    >
      Back to festivals
    </Button>
  );

  if (error) {
    return (
      <div className="space-y-4">
        {back}
        <div role="alert" className="text-text-danger">
          {error}
        </div>
        <Button type="button" variant="secondary" onClick={() => setAttempt((n) => n + 1)} className="min-h-11">
          {RETRY_LABEL}
        </Button>
      </div>
    );
  }
  if (!preview) return <LoadingState label="Loading preview…" />;

  const day = preview.days[dayIndex];
  return (
    <div className="space-y-6">
      {back}
      <div>
        <h2 className="text-xl font-semibold text-text-primary">Preview: {preview.name}</h2>
        <p className="text-sm text-text-muted">What attendees see. Read-only. Your own festival does not change.</p>
        <p className="text-sm text-text-secondary mt-1">
          {[preview.dateRange, preview.location].filter(Boolean).join(' · ')}
        </p>
      </div>

      {preview.warnings.length > 0 && (
        <ul role="alert" className="rounded-xl border border-accent-amber/40 bg-[var(--color-amber-a08)] p-3 text-sm text-accent-amber list-disc list-inside">
          {preview.warnings.map((w) => (
            <li key={w} className="text-text-primary">
              {w}
            </li>
          ))}
        </ul>
      )}

      {preview.days.length === 0 ? (
        <p className="text-sm text-text-muted">No days yet.</p>
      ) : (
        <div role="group" aria-label="Festival days" className="flex flex-wrap gap-2">
          {preview.days.map((d, i) => (
            <button
              key={d.key}
              type="button"
              aria-pressed={i === dayIndex}
              onClick={() => setDayIndex(i)}
              className={`px-4 py-2 min-h-11 rounded-xl text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua ${
                i === dayIndex ? 'bg-accent-aqua/20 text-accent-aqua' : 'bg-bg-card text-text-secondary'
              }`}
            >
              {d.label}
            </button>
          ))}
        </div>
      )}

      {day && day.sets.length === 0 && <p className="text-sm text-text-muted">No sets on this day.</p>}
      {day && day.sets.length > 0 && (
        <ul className="divide-y divide-glass-border rounded-xl border border-glass-border bg-bg-card/60">
          {day.sets.map((set) => (
            <li key={set.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-sm">
              <span
                aria-hidden="true"
                className="inline-block h-3 w-3 shrink-0 rounded-full"
                style={{ backgroundColor: colorFor(set.stageColor) }}
              />
              <span className="shrink-0 text-text-muted sm:w-32">{set.time.trim() || 'Time TBA'}</span>
              <span className="min-w-0 basis-full break-words text-text-primary sm:flex-1 sm:basis-0">{set.artist}</span>
              <span className="min-w-0 break-words text-text-muted">{set.stageName}</span>
            </li>
          ))}
        </ul>
      )}

      {preview.lineup.length > 0 && (
        <div>
          <h3 className="type-label text-text-primary mb-2">Announced acts ({preview.lineup.length})</h3>
          <ul className="divide-y divide-glass-border rounded-xl border border-glass-border bg-bg-card/60">
            {preview.lineup.map((entry) => (
              <li key={entry.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm">
                <span className="min-w-0 basis-full break-words text-text-primary sm:flex-1 sm:basis-0">{entry.name}</span>
                {entry.tier !== null && <span className="text-text-muted">Tier {entry.tier}</span>}
                <span className="text-text-muted">{entry.dayLabel || 'Day TBA'}</span>
                <span className="text-text-muted">
                  {entry.status === 'cancelled' ? 'Cancelled' : entry.scheduled ? 'Scheduled' : 'Announced'}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <h3 className="type-label text-text-primary mb-2">Stages</h3>
        {preview.stages.length === 0 && <p className="text-sm text-text-muted">No stages.</p>}
        <ul className="space-y-1">
          {preview.stages.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <span
                aria-hidden="true"
                className="inline-block h-3 w-3 shrink-0 rounded-full"
                style={{ backgroundColor: colorFor(s.color) }}
              />
              <span className="min-w-0 break-words text-text-primary">{s.name}</span>
              <span className="min-w-0 break-words text-text-muted">{s.pinned ? 'On map' : 'No map pin'}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
