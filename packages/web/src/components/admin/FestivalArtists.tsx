import { mapErrorToUserMessage } from '@festie/shared/services/api';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  artistChangedText,
  artistDraftChanges,
  artistDraftClash,
  artistDraftHasChanges,
  artistDraftOn,
  askedArtistDraft,
  changeEverywhereText,
  changedArtistFrom,
  dropArtistDraft,
  fieldsToAsk,
  hasArtistEdits,
  keepNewerArtists,
  listDuplicateArtists,
  listFestivalArtists,
  refreshSpotifyDetails,
  refreshStaleSpotifyDetails,
  replaceArtistRow,
  searchArtists,
  settleArtistDraft,
  typeInArtistDraft,
  updateArtist,
  verifyArtist,
} from '@festie/shared/services';
import type { AdminArtist, AdminArtistRow, ArtistDraft, ArtistTextField, HeldArtistDraft } from '@festie/shared/services';
import { isSafeExternalUrl, platformLabel } from '@festie/shared/utils';
import Button from '../ui/Button';
import LoadingState from '../ui/LoadingState';
import ConfirmDialog from '../ui/ConfirmDialog';
import { INPUT_CLASS, PANEL_CLASS } from './adminStyles';
import { useShowMoreFocus } from '../../hooks/useShowMoreFocus';
import { useUnsavedChangesGuard } from '../../hooks/useUnsavedChangesGuard';
import ArtistMerge from './ArtistMerge';
import SpotifyCandidates from './SpotifyCandidates';

interface FestivalArtistsProps {
  /** Leave out with `festivalName` and `onClose` for the global repository: the festival-only controls are hidden. */
  festivalId?: string;
  festivalName?: string;
  onClose?: () => void;
  /** Starts the All artists search with this name. */
  initialQuery?: string;
}

type Scope = 'festival' | 'all' | 'duplicates';
type RowStatus = { kind: 'saving' | 'saved' | 'conflict' | 'error'; message?: string };

/** Typing in the search box waits this long, so a name is one request, not one per key. */
const SEARCH_DELAY_MS = 300;
/** The list shows this many artists at a time. */
const ARTIST_PAGE = 50;

/**
 * Admin: one screen for every artist task. An edit changes every festival that lists the artist,
 * past ones too, so the first save of an artist on other festivals asks "Change it everywhere?".
 * Each row saves on its own. "Find Spotify links" opens the candidate picker: nothing is linked without a pick.
 */
export default function FestivalArtists({ festivalId, festivalName = '', onClose, initialQuery = '' }: FestivalArtistsProps) {
  const [artists, setArtists] = useState<AdminArtistRow[]>([]);
  const [loading, setLoading] = useState(true);
  // A one-letter search can return hundreds of rows: show a page of them and let the admin ask for more.
  const [limit, setLimit] = useState(ARTIST_PAGE);
  const focusNewRows = useShowMoreFocus();
  const [reloading, setReloading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [scope, setScope] = useState<Scope>(festivalId ? 'festival' : 'all');
  const [query, setQuery] = useState(initialQuery);
  const [noLinksOnly, setNoLinksOnly] = useState(false);
  const [unverifiedOnly, setUnverifiedOnly] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, HeldArtistDraft>>({});
  const [status, setStatus] = useState<Record<string, RowStatus>>({});
  const [asked, setAsked] = useState<Set<string>>(new Set());
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [filling, setFilling] = useState(false);
  const [fillNote, setFillNote] = useState<string | null>(null);
  const [mergeId, setMergeId] = useState<string | null>(null);

  // Each load takes a number. A reply that arrives after a newer load started is dropped.
  const latestLoad = useRef(0);
  const load = useCallback(async () => {
    const mine = ++latestLoad.current;
    const list =
      scope === 'festival' && festivalId
        ? await listFestivalArtists(festivalId)
        : scope === 'duplicates'
          ? await listDuplicateArtists()
          : await searchArtists(query.trim());
    if (mine === latestLoad.current) setArtists((shown) => keepNewerArtists(shown, list));
  }, [scope, festivalId, query]);

  // Only the first load replaces the screen: later loads leave the toolbar and the search box mounted.
  const refresh = useCallback(async () => {
    const mine = latestLoad.current + 1;
    setLoadError(false);
    setReloading(true);
    try {
      await load();
    } catch {
      if (mine === latestLoad.current) setLoadError(true);
    } finally {
      if (mine === latestLoad.current) {
        setLoading(false);
        setReloading(false);
      }
    }
  }, [load]);

  useEffect(() => {
    const wait = scope === 'all' && query.trim() ? SEARCH_DELAY_MS : 0;
    const timer = setTimeout(() => void refresh(), wait);
    return () => clearTimeout(timer);
  }, [refresh, scope, query]);

  const { confirmLeave, guardDialog } = useUnsavedChangesGuard(hasArtistEdits(drafts, artists));

  const draftOf = (artist: AdminArtistRow) => artistDraftOn(artist, drafts[artist.id]);
  const patchDraft = (artist: AdminArtistRow, patch: Partial<ArtistDraft>) =>
    setDrafts((d) => ({ ...d, [artist.id]: typeInArtistDraft(artist, d[artist.id], patch) }));
  const setRowStatus = (id: string, next: RowStatus | null) =>
    setStatus((s) => {
      const { [id]: _gone, ...rest } = s;
      return next ? { ...rest, [id]: next } : rest;
    });

  /** Says what somebody else changed, once: the next save sends the typed text over it. */
  const askAgain = (artist: AdminArtist, clash: ArtistTextField[]) => {
    setDrafts((d) => askedArtistDraft(d, artist, clash));
    setRowStatus(artist.id, { kind: 'conflict', message: artistChangedText(artist, clash) });
  };

  const save = async (artist: AdminArtistRow) => {
    const sent = draftOf(artist);
    const clash = fieldsToAsk(artist, drafts[artist.id]);
    if (clash.length > 0) return askAgain(artist, clash);
    setAsked((s) => new Set(s).add(artist.id));
    setRowStatus(artist.id, { kind: 'saving' });
    try {
      const saved = await updateArtist(artist.id, artist.updatedAt, artistDraftChanges(artist, sent));
      setArtists((list) => replaceArtistRow(list, saved.artist));
      setDrafts((d) => {
        const held = d[artist.id];
        return held ? { ...d, [artist.id]: settleArtistDraft(artist, held, sent, saved.artist) } : d;
      });
      setRowStatus(artist.id, { kind: 'saved' });
    } catch (err) {
      const current = changedArtistFrom(err);
      if (current) {
        // The new version comes in under what was typed (artistDraftOn), so the edit is not lost.
        setArtists((list) => replaceArtistRow(list, current));
        askAgain(current, artistDraftClash(sent, artist, current));
        return;
      }
      setRowStatus(artist.id, { kind: 'error', message: mapErrorToUserMessage(err, "Couldn't save. Try again.") });
    }
  };

  const fillPhotos = async () => {
    if (!festivalId) return;
    setFilling(true);
    setFillNote(null);
    try {
      const done = await refreshSpotifyDetails(festivalId);
      setFillNote(`Filled ${done.updated}, nothing to fill for ${done.skipped}, Spotify had no data for ${done.unavailable}.`);
      await refresh();
    } catch (err) {
      setFillNote(mapErrorToUserMessage(err, "Couldn't fill photos. Try again."));
    } finally {
      setFilling(false);
    }
  };

  const refreshStale = async () => {
    setFilling(true);
    setFillNote(null);
    try {
      const done = await refreshStaleSpotifyDetails();
      const more = done.rateLimited ? ' Spotify asked us to slow down: run it again later.' : '';
      setFillNote(`Checked ${done.checked}: updated ${done.updated}, unchanged ${done.unchanged}, Spotify lookup failed for ${done.unavailable + done.failed}.${more}`);
      await refresh();
    } catch (err) {
      setFillNote(mapErrorToUserMessage(err, "Couldn't refresh Spotify data. Try again."));
    } finally {
      setFilling(false);
    }
  };

  const verify = async (artist: AdminArtistRow) => {
    setRowStatus(artist.id, { kind: 'saving' });
    try {
      const done = await verifyArtist(artist.id);
      setArtists((list) => replaceArtistRow(list, done));
      setRowStatus(artist.id, { kind: 'saved', message: 'Verified' });
    } catch (err) {
      setRowStatus(artist.id, { kind: 'error', message: mapErrorToUserMessage(err, "Couldn't verify. Try again.") });
    }
  };

  const requestSave = (artist: AdminArtistRow) => {
    if (artist.alsoOn > 0 && !asked.has(artist.id)) setConfirmId(artist.id);
    else void save(artist);
  };

  const shown = useMemo(() => artists.filter((a) => (!noLinksOnly || a.linkCount === 0) && (!unverifiedOnly || a.verified === false)), [artists, noLinksOnly, unverifiedOnly]);
  const linked = artists.filter((a) => a.linkCount > 0).length;
  const confirming = artists.find((a) => a.id === confirmId) ?? null;

  if (loading && !loadError) return <LoadingState label="Loading artists…" />;

  return (
    <div className="space-y-4">
      {festivalId ? (
        <div className="flex items-center justify-between gap-2">
          <h2 className="type-label text-text-primary">Artists: {festivalName || 'Untitled'}</h2>
          {onClose && (
            <Button variant="secondary" size="sm" onClick={() => confirmLeave(onClose)}>
              Back
            </Button>
          )}
        </div>
      ) : (
        <h2 className="sr-only">Artists</h2>
      )}
      {artists.length > 0 && (
        <p className="text-sm text-text-secondary">
          {linked} of {artists.length} {artists.length === 1 ? 'artist has' : 'artists have'} a link.
        </p>
      )}

      <div role="group" aria-label="Show" className="flex flex-wrap items-center gap-2">
        {([
          ...(festivalId ? [{ label: 'On this festival', active: scope === 'festival', toggle: () => setScope('festival') }] : []),
          { label: 'All artists', active: scope === 'all', toggle: () => setScope('all') },
          { label: 'Possible duplicates', active: scope === 'duplicates', toggle: () => setScope('duplicates') },
          { label: 'No links', active: noLinksOnly, toggle: () => setNoLinksOnly((v) => !v) },
          { label: 'Unverified', active: unverifiedOnly, toggle: () => setUnverifiedOnly((v) => !v) },
        ] as const).map(({ label, active, toggle }) => (
          <button
            key={label}
            type="button"
            aria-pressed={active}
            onClick={toggle}
            className={`px-4 py-2 min-h-11 rounded-full text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua ${
              active ? 'bg-accent-aqua/20 text-accent-aqua' : 'bg-bg-primary text-text-muted hover:bg-bg-card/80'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-glass-border pt-3">
        {festivalId && (
          <>
            <Button size="sm" variant="secondary" disabled={findOpen} onClick={() => setFindOpen(true)}>
              Find Spotify links
            </Button>
            <Button size="sm" variant="secondary" disabled={filling} onClick={() => void fillPhotos()}>
              {filling ? 'Filling…' : 'Fill photos from Spotify'}
            </Button>
          </>
        )}
        <Button size="sm" variant="secondary" disabled={filling} onClick={() => void refreshStale()}>
          Refresh old Spotify data
        </Button>
      </div>

      {fillNote && <p role="status" className="text-sm text-text-secondary">{fillNote}</p>}

      {scope === 'all' && (
        <input
          type="search"
          aria-label="Search artists"
          placeholder="Search by name"
          className={INPUT_CLASS}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      )}

      {findOpen && festivalId && <SpotifyCandidates festivalId={festivalId} onApplied={() => void refresh()} onClose={() => setFindOpen(false)} />}

      {loadError && (
        <div role="alert" className="flex items-center gap-3 text-sm text-text-secondary">
          <span>Couldn’t load the artists.</span>
          <Button size="sm" onClick={() => void refresh()}>
            Try again
          </Button>
        </div>
      )}
      {reloading && !loadError && <p role="status" className="text-sm text-text-muted">Loading artists…</p>}
      {!loadError && !reloading && shown.length === 0 && (
        <p className="text-sm text-text-muted">
          No artists to show.
          {scope === 'festival' && artists.length === 0 && ' This festival has no artist records yet. Use All artists to look an artist up by name.'}
        </p>
      )}
      <ul className="space-y-2">
        {shown.slice(0, limit).map((artist) => {
          const open = openId === artist.id;
          const draft = draftOf(artist);
          const rowStatus = status[artist.id];
          const links = Object.entries(artist.links);
          return (
            <li key={artist.id} className={`${PANEL_CLASS} backdrop-blur-xl p-3 space-y-3`}>
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpenId(open ? null : artist.id)}
                className="flex w-full flex-wrap items-center justify-between gap-2 text-left"
              >
                <span className="text-sm text-text-primary break-words">
                  {artist.name}
                  {artist.label && <span className="ml-1 text-text-muted">({artist.label})</span>}
                  {artist.verified === false && <span className="ml-2 rounded-full bg-accent-amber/20 px-2 py-0.5 text-xs text-accent-amber">Unverified</span>}
                </span>
                <span className="text-xs text-text-muted">
                  {links.length === 0 ? 'No links' : links.map(([platform]) => platformLabel(platform)).join(', ')}
                  {artist.alsoOn > 0 && ` · Also on ${artist.alsoOn} ${artist.alsoOn === 1 ? 'festival' : 'festivals'}`}
                </span>
                <span className="sr-only">{open ? ', collapse' : ', edit'}</span>
              </button>

              {open && (
                <div className="space-y-3">
                  {links.length > 0 && (
                    <ul className="space-y-1">
                      {links.map(([platform, url]) => {
                        const removed = draft.removed.includes(platform);
                        return (
                          <li key={platform} className="flex items-center justify-between gap-2 text-xs text-text-secondary">
                            <span className={removed ? 'line-through' : undefined}>
                              {isSafeExternalUrl(url) ? (
                                <a href={url} target="_blank" rel="noopener noreferrer" className="text-accent-aqua underline">
                                  {platformLabel(platform)}
                                </a>
                              ) : (
                                platformLabel(platform)
                              )}
                            </span>
                            <Button
                              size="sm"
                              variant={removed ? 'secondary' : 'danger'}
                              aria-label={`${removed ? 'Keep' : 'Remove'} ${platformLabel(platform)} link for ${artist.name}`}
                              onClick={() =>
                                patchDraft(artist, {
                                  removed: removed ? draft.removed.filter((p) => p !== platform) : [...draft.removed, platform],
                                })
                              }
                            >
                              {removed ? 'Keep' : 'Remove'}
                            </Button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  <input
                    type="text"
                    aria-label={`Name for ${artist.name}`}
                    placeholder="Artist name"
                    maxLength={300}
                    className={INPUT_CLASS}
                    value={draft.name}
                    onChange={(e) => patchDraft(artist, { name: e.target.value })}
                  />
                  <input
                    type="url"
                    aria-label={`Add link for ${artist.name}`}
                    placeholder="Paste a link. Festie detects the platform."
                    className={INPUT_CLASS}
                    value={draft.addLink}
                    onChange={(e) => patchDraft(artist, { addLink: e.target.value })}
                  />
                  {(artist.sameName || artist.label) && (
                    <input
                      type="text"
                      aria-label={`Note to tell ${artist.name} apart`}
                      placeholder="Note to tell them apart, for example UK"
                      maxLength={40}
                      className={INPUT_CLASS}
                      value={draft.label}
                      onChange={(e) => patchDraft(artist, { label: e.target.value })}
                    />
                  )}
                  {mergeId === artist.id && (
                    <ArtistMerge
                      artist={artist}
                      suggested={artists.filter((other) => artist.duplicateOf?.includes(other.id))}
                      onMerged={(goneId) => {
                        setDrafts((d) => dropArtistDraft(d, goneId));
                        setOpenId(null);
                        void refresh();
                      }}
                      onStale={() => void refresh()}
                      onClose={() => setMergeId(null)}
                    />
                  )}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <Button
                      size="sm"
                      disabled={rowStatus?.kind === 'saving' || !artistDraftHasChanges(artist, draft)}
                      aria-label={`Save ${artist.name}`}
                      onClick={() => requestSave(artist)}
                    >
                      Save
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={mergeId === artist.id}
                      aria-label={`Merge ${artist.name} into another artist`}
                      onClick={() => setMergeId(artist.id)}
                    >
                      Merge into…
                    </Button>
                    {artist.verified === false && (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={rowStatus?.kind === 'saving'}
                        aria-label={`Verify ${artist.name}`}
                        onClick={() => void verify(artist)}
                      >
                        Verify
                      </Button>
                    )}
                    {rowStatus?.kind === 'saving' && <span className="text-xs text-text-muted">Saving…</span>}
                    {rowStatus?.kind === 'saved' && (
                      <span role="status" className="text-xs text-accent-aqua">
                        {rowStatus.message ?? 'Saved'}
                      </span>
                    )}
                  </div>
                  {(rowStatus?.kind === 'conflict' || rowStatus?.kind === 'error') && (
                    <p role="alert" className="text-xs text-text-danger">
                      {rowStatus.message}
                    </p>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {shown.length > limit && (
        <div className="flex flex-wrap items-center gap-3 text-sm text-text-muted">
          <span>{`Showing ${limit} of ${shown.length}. Narrow the search to find an artist faster.`}</span>
          <Button
            size="sm"
            variant="secondary"
            onClick={(e) => {
              focusNewRows(e.currentTarget, e.currentTarget.parentElement?.previousElementSibling?.lastElementChild);
              setLimit((n) => n + ARTIST_PAGE);
            }}
          >
            Show more
          </Button>
        </div>
      )}

      <ConfirmDialog
        open={confirming !== null}
        onOpenChange={(next) => {
          if (!next) setConfirmId(null);
        }}
        title="Change everywhere?"
        description={confirming ? changeEverywhereText(confirming.name, confirming.alsoOn) : ''}
        confirmLabel="Change everywhere"
        onConfirm={() => {
          const target = confirming;
          setConfirmId(null);
          if (target) void save(target);
        }}
      />
      {guardDialog}
    </div>
  );
}
