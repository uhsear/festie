import { useEffect, useMemo, useState } from 'react';
import {
  ARTIST_CHANGED,
  artistTitle,
  buildMergePick,
  differingMergeFields,
  getArtistUse,
  mergeArtists,
  mergeFestivalCount,
  mergePreviewText,
  searchArtists,
} from '@festie/shared/services';
import { ApiClientError, mapErrorToUserMessage } from '@festie/shared/services/api';
import { withReauth } from '@festie/shared/services/admin';
import type { AdminArtistRow, ArtistUse, MergeField, MergeSelection } from '@festie/shared/services';
import { useReauthPrompt } from '../../hooks/useReauthPrompt';
import { useToast } from '../../lib/toastContext';
import Button from '../ui/Button';
import Radio from '../ui/Radio';
import { INPUT_CLASS } from './adminStyles';

interface ArtistMergeProps {
  /** The artist whose row is open. The editor picks the other artist and which of the two survives. */
  artist: AdminArtistRow;
  /** The artists the list says this one may duplicate. They come first, whatever the search finds. */
  suggested?: AdminArtistRow[];
  /** Called after a merge with the id of the artist that is gone: the list behind this panel reloads. */
  onMerged: (goneId: string) => void;
  /** Called when the server says an artist changed: the list reloads and the panel stays open. */
  onStale?: () => void;
  onClose: () => void;
}

type Side = MergeSelection;
type Field = MergeField;

const SEARCH_DELAY_MS = 300;
const appearances = (use: ArtistUse) => use.counts.sets + use.counts.lineupEntries;
const optionRow = 'items-center px-2 rounded-xl border border-glass-border text-sm text-text-primary';

/**
 * Admin, web only: merge two artists. The editor picks the other artist, which one survives (default:
 * the one with more appearances) and, for each field where both differ, which value stays. The preview
 * says how many appearances move. A merge cannot be undone, so it asks for a recent password check.
 */
export default function ArtistMerge({ artist, suggested = [], onMerged, onStale, onClose }: ArtistMergeProps) {
  const { toast } = useToast();
  const { askPassword, reauthDialog } = useReauthPrompt();
  const [query, setQuery] = useState(artist.name);
  const [found, setFound] = useState<AdminArtistRow[]>([]);
  const [searching, setSearching] = useState(false);
  const [other, setOther] = useState<AdminArtistRow | null>(null);
  const [uses, setUses] = useState<{ this: ArtistUse; other: ArtistUse } | null>(null);
  const [survivor, setSurvivor] = useState<Side>('this');
  const [choice, setChoice] = useState<Partial<Record<Field, Side>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (other) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const rows = await searchArtists(query.trim());
        if (!cancelled) setFound(rows.filter((row) => row.id !== artist.id));
      } catch {
        if (!cancelled) setError("Couldn't search the artists. Try again.");
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, SEARCH_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, other, artist.id]);

  const choose = async (row: AdminArtistRow) => {
    setError(null);
    setBusy(true);
    try {
      const [mine, theirs] = await Promise.all([getArtistUse(artist.id), getArtistUse(row.id)]);
      setUses({ this: mine, other: theirs });
      setSurvivor(appearances(theirs) > appearances(mine) ? 'other' : 'this');
      setChoice({});
      setOther(row);
    } catch {
      setError("Couldn't load where these artists play. Try again.");
    } finally {
      setBusy(false);
    }
  };

  // The list's suggested partners lead: a name search cannot find a partner whose name differs by one letter.
  const candidates = [...suggested, ...found.filter((row) => !suggested.some((s) => s.id === row.id))];
  const options = useMemo(() => (other ? differingMergeFields(artist, other) : []), [artist, other]);

  const merge = async () => {
    if (!other || !uses) return;
    const winner = survivor === 'this' ? artist : other;
    const loser = survivor === 'this' ? other : artist;
    const pick = buildMergePick(choice, survivor);
    const acceptedFestivals = mergeFestivalCount(uses.this, uses.other);
    setError(null);
    setBusy(true);
    try {
      const done = await withReauth(() => mergeArtists(winner, loser, { pick, acceptedFestivals }), askPassword, {
        retryWrongPassword: true,
      });
      if (done === null) return;
      toast('Merged.', 'success');
      onMerged(loser.id);
      onClose();
    } catch (err) {
      setError(mapErrorToUserMessage(err, "Couldn't merge these artists. Try again."));
      if (err instanceof ApiClientError && err.code === ARTIST_CHANGED) {
        // The tokens and counts are stale: reload the list and start the pair again.
        setOther(null);
        setUses(null);
        onStale?.();
      }
    } finally {
      setBusy(false);
    }
  };

  const winner = other && (survivor === 'this' ? artist : other);
  const loser = other && (survivor === 'this' ? other : artist);
  const loserUse = uses && (survivor === 'this' ? uses.other : uses.this);

  return (
    <div className="space-y-3 rounded-xl border border-glass-border p-3" aria-label={`Merge ${artist.name}`} role="group">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm text-text-primary">Merge {artistTitle(artist)} with…</h3>
        <Button size="sm" variant="secondary" onClick={onClose}>
          Cancel
        </Button>
      </div>

      {!other && (
        <>
          <input
            type="search"
            aria-label="Search for the other artist"
            placeholder="Search by name"
            className={INPUT_CLASS}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {searching && <p className="text-xs text-text-muted">Searching…</p>}
          {!searching && candidates.length === 0 && <p className="text-xs text-text-muted">No other artist matches.</p>}
          <ul className="space-y-1">
            {candidates.slice(0, 20).map((row) => (
              <li key={row.id}>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  aria-label={`Merge with ${artistTitle(row)}`}
                  onClick={() => void choose(row)}
                >
                  {artistTitle(row)}
                </Button>
              </li>
            ))}
          </ul>
        </>
      )}

      {other && uses && winner && loser && loserUse && (
        <div className="space-y-3">
          <fieldset className="space-y-1">
            <legend className="text-sm text-text-muted">Which artist stays?</legend>
            {(['this', 'other'] as const).map((side) => {
              const row = side === 'this' ? artist : other;
              return (
                <Radio
                  key={side}
                  className={optionRow}
                  name="merge-survivor"
                  checked={survivor === side}
                  onChange={() => setSurvivor(side)}
                  label={
                    <>
                      {artistTitle(row)} <span className="text-text-muted">({appearances(uses[side])} appearances)</span>
                    </>
                  }
                />
              );
            })}
          </fieldset>

          {options.map((option) => {
            const picked = choice[option.field] ?? survivor;
            return (
              <fieldset key={option.field} className="space-y-1">
                <legend className="text-sm text-text-muted">{option.label}</legend>
                {(['this', 'other'] as const).map((side) => (
                  <Radio
                    key={side}
                    className={`${optionRow} break-all`}
                    name={`merge-${option.field}`}
                    aria-label={`${option.label}: ${option[side]}`}
                    checked={picked === side}
                    onChange={() => setChoice((c) => ({ ...c, [option.field]: side }))}
                    label={option[side]}
                  />
                ))}
              </fieldset>
            );
          })}

          <p className="text-sm text-text-secondary">{mergePreviewText(loser, winner, loserUse)}</p>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" isLoading={busy} loadingLabel="Merging…" onClick={() => void merge()}>
              Merge
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => {
                setOther(null);
                setUses(null);
              }}
            >
              Pick another artist
            </Button>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="text-xs text-text-danger">
          {error}
        </p>
      )}
      {reauthDialog}
    </div>
  );
}
