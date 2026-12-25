import { useMemo, useState } from 'react';
import RovingGroup from './ui/RovingGroup';
import { useFestivalStore } from '@festie/shared/stores';
import { useFestival, useBulkAddPicks, useFestivalEnded } from '@festie/shared/hooks';
import type { Priority } from '@festie/shared/types';
import { PRIORITY_OPTIONS } from '@festie/shared/constants';
import { buildBulkPickGroups, BULK_GENRE_PREVIEW, BULK_SCOPE_LABEL, spotifyAttributionFor } from '@festie/shared/utils';
import Button from './ui/Button';
import Badge from './ui/Badge';
import PriorityIcon from './ui/PriorityIcon';
import SpotifyAttribution from './features/SpotifyAttribution';
import { useUndoNotifier } from '../hooks/useUndoNotifier';
import { Layers, Sparkles, ChevronDown } from 'lucide-react';

// M2 bulk pick helpers (before-festival planning). Operates ENTIRELY on the
// cached festivalDataStore.sets / .stages + artist genres — no network reads —
// and applies a whole group in ONE coalesced write via the shared
// `useBulkAddPicks` hook (a single PUT, offline-native + queued).
//
// Groups span every festival day (same scope as mobile), and the result toast
// reports the true count and offers Undo:
//   • "Add all must-see on this stage"  (per stage)
//   • per-genre  (every set whose artists list that genre)
// The chosen priority defaults to must-see (the headline "must-see on a stage"
// ask) but can be switched to want/maybe before applying.

export default function PickBulkActions() {
  const sets = useFestivalStore((s) => s.sets);
  const stages = useFestivalStore((s) => s.stages);
  const { getStageName } = useFestival();
  const { busyKey, add } = useBulkAddPicks(useUndoNotifier());
  const ended = useFestivalEnded();

  const [open, setOpen] = useState(false);
  const [priority, setPriority] = useState<Priority>('must');
  const [showAllGenres, setShowAllGenres] = useState(false);

  const { stages: stageGroups, genres: genreGroups } = useMemo(
    () => buildBulkPickGroups(sets, stages, getStageName),
    [sets, stages, getStageName],
  );

  // The genre groups are named from Spotify genres, so they carry the attribution (Spotify Developer Policy II.4).
  const genreAttribution = useMemo(() => spotifyAttributionFor(sets.flatMap((set) => set.artists ?? [])), [sets]);

  const hasGroups = stageGroups.length > 0 || genreGroups.length > 0;
  // Nothing is left to plan once the festival is over, and an archived one would refuse the picks.
  if (!hasGroups || ended) return null;

  return (
    <div className="mb-3 rounded-lg border border-border bg-bg-card">
      <button
        type="button"
        className="flex items-center gap-2 w-full px-4 py-3 text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2 rounded-lg"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <Sparkles className="w-4 h-4 text-accent-aqua" aria-hidden="true" />
        <span className="text-sm font-semibold">{`Bulk add picks · ${BULK_SCOPE_LABEL}`}</span>
        <ChevronDown
          className={`w-4 h-4 ml-auto text-text-muted transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div className="px-4 pb-4 pt-1 border-t border-border">
          {/* Priority selector — which bucket the bulk add lands in. */}
          <div className="flex flex-wrap items-center gap-2 mb-3">
          <span className="text-xs text-text-muted">Add as</span>
          <RovingGroup itemRole="radio" className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Priority for bulk add">
            {PRIORITY_OPTIONS.map((p) => (
              <button
                key={p.value}
                type="button"
                role="radio"
                aria-checked={priority === p.value}
                aria-label={p.label}
                onClick={() => setPriority(p.value)}
                className={`inline-flex items-center gap-1 text-xs px-3 min-h-11 rounded-full border cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2 ${
                  priority === p.value
                    ? 'border-accent-aqua text-accent-aqua bg-bg-card-hover'
                    : 'border-border text-text-secondary hover:bg-bg-card-hover'
                }`}
              >
                <PriorityIcon priority={p.value} className="w-4 h-4" filled={priority === p.value} />
                {p.short}
              </button>
            ))}
          </RovingGroup>
          </div>

          {stageGroups.length > 0 && (
            <div className="mb-3">
              <div className="flex items-center gap-1.5 mb-1.5 text-xs font-medium text-text-secondary">
                <Layers className="w-4 h-4" aria-hidden="true" />
                By stage
              </div>
              <div className="flex flex-wrap gap-2">
                {stageGroups.map((g) => (
                  <Button
                    key={g.key}
                    variant="secondary"
                    size="sm"
                    type="button"
                    isLoading={busyKey === g.key}
                    disabled={!!busyKey}
                    onClick={() => add(g, priority)}
                    aria-label={`Add all ${g.setIds.length} sets on ${g.label}, all days`}
                  >
                    {g.label}
                    <Badge variant="outline">{g.setIds.length}</Badge>
                  </Button>
                ))}
              </div>
            </div>
          )}

          {genreGroups.length > 0 && (
            <div>
              <div className="flex items-center gap-1.5 mb-1.5 text-xs font-medium text-text-secondary">
                <Sparkles className="w-4 h-4" aria-hidden="true" />
                By genre
              </div>
              {genreAttribution && <SpotifyAttribution href={genreAttribution.href} className="mb-1.5" />}
              <div className="flex flex-wrap gap-2">
                {(showAllGenres ? genreGroups : genreGroups.slice(0, BULK_GENRE_PREVIEW)).map((g) => (
                  <Button
                    key={g.key}
                    variant="secondary"
                    size="sm"
                    type="button"
                    isLoading={busyKey === g.key}
                    disabled={!!busyKey}
                    onClick={() => add(g, priority)}
                    aria-label={`Add all ${g.setIds.length} ${g.label} sets, all days`}
                  >
                    {g.label}
                    <Badge variant="outline">{g.setIds.length}</Badge>
                  </Button>
                ))}
              </div>
              {genreGroups.length > BULK_GENRE_PREVIEW && (
                <Button
                  variant="ghost"
                  size="sm"
                  type="button"
                  className="mt-2"
                  aria-expanded={showAllGenres}
                  onClick={() => setShowAllGenres((v) => !v)}
                >
                  {showAllGenres ? 'Show fewer genres' : 'Show all genres'}
                </Button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
