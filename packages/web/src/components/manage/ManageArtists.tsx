import React, { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import { artistTitle, changedArtistFrom, type AdminArtistRow, type ArtistMatchResult } from '@festie/shared/services/adminArtists';
import { describeSuggestedChanges } from '@festie/shared/services/adminArtistSuggestions';
import {
  canEditOrgFestival,
  createManageArtist,
  fetchManageArtistSuggestions,
  matchManageArtists,
  searchManageArtists,
  updateManageArtist,
  type ManageOrganization,
} from '@festie/shared/services/organizer';
import { useToast } from '../../lib/toastContext';
import Button from '../ui/Button';
import ConfirmDialog from '../ui/ConfirmDialog';
import EmptyState from '../ui/EmptyState';
import { INPUT_CLASS } from '../admin/adminStyles';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';

interface Props {
  organization: ManageOrganization;
  /** Tells the page whether this screen holds unsaved text, so a tab or organization switch can ask first. */
  onDirtyChange?: (dirty: boolean) => void;
}

// Native bubbles are not persistent and iOS Safari skips some, so these forms check themselves (noValidate).
const validLink = (value: string) => {
  try {
    return /^https?:$/.test(new URL(value).protocol);
  } catch {
    return false;
  }
};
const NAME_ERROR = 'Enter the artist name.';
const LINK_ERROR = 'Enter a full web address starting with https://.';

const FieldError = ({ id, text }: { id: string; text: string }) => (
  <span id={id} role="alert" className="text-text-danger">
    {text}
  </span>
);

const STATUS_TEXT = { pending: 'Pending review', accepted: 'Accepted', rejected: 'Rejected' } as const;
const MATCH_TEXT = { linked: 'Already on Festie', pick: 'Several match. Search the name to choose', new: 'Not on Festie yet' } as const;

const SEARCH_LIMIT = 20; // the server's default page (routes/manage-artists.ts)
const MAX_MATCH_NAMES = 50;
const SUGGESTIONS_SHOWN = 10;

const STATUS_CHIP = {
  pending: 'border-accent-amber text-accent-amber',
  accepted: 'border-accent-aqua text-accent-aqua',
  rejected: 'border-glass-border text-text-secondary',
} as const;

const day = (iso: string) => {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? '' : new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

/**
 * The artists screen of /manage: search and match artists, create one, edit one, and read the verdicts on the
 * suggestions the organization sent (routes/manage-artists.ts). The server decides whether an edit saves at once or
 * becomes a suggestion for an admin.
 */
export default function ManageArtists({ organization, onDirtyChange }: Props) {
  const queryClient = useQueryClient();
  const { toast, toastError } = useToast();
  const [q, setQ] = useState('');
  const [submitted, setSubmitted] = useState('');
  const [names, setNames] = useState('');
  const [matches, setMatches] = useState<ArtistMatchResult[] | null>(null);
  const [newName, setNewName] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [newLink, setNewLink] = useState('');
  const [editing, setEditing] = useState<AdminArtistRow | null>(null);
  const [draft, setDraft] = useState({ name: '', label: '', addLink: '' });
  const [busy, setBusy] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [showAllSuggestions, setShowAllSuggestions] = useState(false);
  const [editTried, setEditTried] = useState(false);
  const [createTried, setCreateTried] = useState(false);
  const firstNewSuggestion = useRef<HTMLLIElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const createNameRef = useRef<HTMLInputElement>(null);
  const matchResultsRef = useRef<HTMLParagraphElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  // Move focus into the form when it opens and back to the Edit button when it closes.
  useEffect(() => {
    if (editing) return nameRef.current?.focus();
    openerRef.current?.focus();
    openerRef.current = null;
  }, [editing]);

  // A suspended organization reads only; so does a viewer. Both see why the controls are off.
  const suspended = organization.status === 'suspended';
  const canWrite = canEditOrgFestival(organization.role) && !suspended;
  const reason = suspended
    ? "Your organization's access is paused. You can look but not change artists."
    : 'Only an owner or editor can change artists. You can look.';

  const found = useQuery({
    queryKey: ['manage', 'artists', submitted],
    queryFn: () => searchManageArtists(submitted),
    retry: false,
  });
  const suggestions = useQuery({ queryKey: ['manage', 'artist-suggestions'], queryFn: fetchManageArtistSuggestions, retry: false });

  // The Show more button unmounts on click, so focus moves to the first suggestion it revealed.
  useEffect(() => {
    if (showAllSuggestions) firstNewSuggestion.current?.focus();
  }, [showAllSuggestions]);

  // The results render below the Match button, off screen on a short window, so bring them into view.
  useEffect(() => {
    if (matches) matchResultsRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [matches]);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['manage'] });

  const match = async (e: React.FormEvent) => {
    e.preventDefault();
    const items = names.split('\n').map((n) => n.trim()).filter(Boolean).slice(0, MAX_MATCH_NAMES).map((name) => ({ name }));
    if (items.length === 0) return;
    setBusy(true);
    try {
      setMatches(await matchManageArtists(items));
    } catch (err) {
      toastError(err, "Couldn't match the names. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const fillCreateName = (name: string) => {
    setNewName(name);
    toast('Name filled in below.', 'info');
    createNameRef.current?.scrollIntoView?.({ block: 'center' });
    createNameRef.current?.focus();
  };

  const nameCount = names.split('\n').filter((n) => n.trim()).length;

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateTried(true);
    if (!newName.trim() || (newLink.trim() && !validLink(newLink.trim()))) return;
    setBusy(true);
    try {
      const artist = await createManageArtist(
        { name: newName.trim(), ...(newLabel.trim() && { label: newLabel.trim() }), ...(newLink.trim() && { link: newLink.trim() }) },
        organization.id,
      );
      toast(`Created ${artistTitle(artist)}. It stays unverified until Festie checks it.`, 'success');
      setNewName('');
      setNewLabel('');
      setNewLink('');
      setCreateTried(false);
      setMatches(null);
      await refresh();
    } catch (err) {
      toastError(err, "Couldn't create the artist. Check the name and try again.");
    } finally {
      setBusy(false);
    }
  };

  const startEdit = (artist: AdminArtistRow, opener: HTMLElement) => {
    openerRef.current = opener;
    setEditTried(false);
    setEditing(artist);
    setDraft({ name: artist.name, label: artist.label, addLink: '' });
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setEditTried(true);
    if (!draft.name.trim() || (draft.addLink.trim() && !validLink(draft.addLink.trim()))) return;
    const changes = {
      ...(draft.name.trim() !== editing.name && { name: draft.name.trim() }),
      ...(draft.label.trim() !== editing.label && { label: draft.label.trim() }),
      ...(draft.addLink.trim() && { addLink: draft.addLink.trim() }),
    };
    if (Object.keys(changes).length === 0) return toast('Nothing changed.', 'info');
    setBusy(true);
    try {
      const result = await updateManageArtist(editing.id, editing.updatedAt, changes, organization.id);
      toast(result.status === 'suggested' ? result.message : `Saved. ${result.festivalsUpdated} festival${result.festivalsUpdated === 1 ? '' : 's'} updated.`, 'success');
      setEditing(null);
      await refresh();
    } catch (err) {
      if ((err as { code?: string })?.code === 'ARTIST_CHANGED') {
        const fresh = changedArtistFrom(err);
        if (fresh) {
          // Keep the draft and reopen on the current row, so the typed changes are not lost.
          toast('Someone changed this artist. Your edits are still here. Save again to apply them.', 'warning');
          setEditing({ ...editing, ...fresh });
        } else {
          toastError(err, "Couldn't save the artist. Reload the list and try again.");
          setEditing(null);
        }
        await refresh();
      } else {
        toastError(err, "Couldn't save the artist. Your changes are still here. Try again.");
      }
    } finally {
      setBusy(false);
    }
  };

  const dirty = !!editing && (draft.name.trim() !== editing.name || draft.label.trim() !== editing.label || draft.addLink.trim() !== '');

  const draftsOpen = dirty || names.trim() !== '' || newName.trim() !== '' || newLabel.trim() !== '' || newLink.trim() !== '';
  useEffect(() => {
    onDirtyChange?.(draftsOpen);
    return () => onDirtyChange?.(false);
  }, [draftsOpen, onDirtyChange]);

  const editNameError = editTried && !draft.name.trim() ? NAME_ERROR : '';
  const editLinkError = editTried && draft.addLink.trim() && !validLink(draft.addLink.trim()) ? LINK_ERROR : '';
  const createNameError = createTried && !newName.trim() ? NAME_ERROR : '';
  const createLinkError = createTried && newLink.trim() && !validLink(newLink.trim()) ? LINK_ERROR : '';

  const editForm = editing && (
    <form aria-label={`Edit ${artistTitle(editing)}`} noValidate onSubmit={(e) => void save(e)} className="w-full space-y-3 rounded-xl border border-accent-aqua p-3">
      <label className="flex flex-col gap-1 text-xs text-text-muted">
        <span>
          Name <span aria-hidden="true">(required)</span>
        </span>
        <input ref={nameRef} required value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} maxLength={300} aria-invalid={!!editNameError || undefined} aria-describedby={editNameError ? 'manage-artist-edit-name-error' : undefined} className={INPUT_CLASS} />
        {editNameError && <FieldError id="manage-artist-edit-name-error" text={editNameError} />}
      </label>
      <label className="flex flex-col gap-1 text-xs text-text-muted">
        Note that tells same-name artists apart
        <input value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} maxLength={200} className={INPUT_CLASS} />
      </label>
      <label className="flex flex-col gap-1 text-xs text-text-muted">
        Add a link
        <input type="url" inputMode="url" value={draft.addLink} onChange={(e) => setDraft({ ...draft, addLink: e.target.value })} maxLength={500} aria-invalid={!!editLinkError || undefined} aria-describedby={editLinkError ? 'manage-artist-edit-link-error' : undefined} className={INPUT_CLASS} placeholder="https://" />
        {editLinkError && <FieldError id="manage-artist-edit-link-error" text={editLinkError} />}
      </label>
      <p className="text-xs text-text-muted">An artist that other festivals also list goes to Festie for review. Until then every festival shows the current details.</p>
      <div className="flex gap-2">
        <Button size="sm" type="submit" isLoading={busy} disabled={!canWrite}>Save</Button>
        <Button size="sm" variant="secondary" onClick={() => (dirty ? setDiscarding(true) : setEditing(null))}>Cancel</Button>
      </div>
    </form>
  );

  return (
    <div className="space-y-6">
      {!canWrite && (
        <p role="status" className="text-sm text-text-secondary">
          {reason}
        </p>
      )}

      <section aria-labelledby="manage-artists-find" className="space-y-3">
        <h3 id="manage-artists-find" className="type-subheading text-text-primary">Find an artist</h3>
        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            setSubmitted(q.trim());
          }}
          className="flex gap-2"
        >
          <input aria-label="Search artists" value={q} onChange={(e) => setQ(e.target.value)} maxLength={100} className={INPUT_CLASS} placeholder="Artist name" />
          <Button size="sm" type="submit" variant="secondary" isLoading={found.isFetching}>Search</Button>
        </form>
        {found.isError ? (
          <EmptyState headingLevel={3} illustration="loadError" compact title="Couldn't load artists" description={mapErrorToUserMessage(found.error, 'Check your connection, then try again.')} cta={{ label: RETRY_LABEL, onClick: () => void found.refetch() }} />
        ) : found.isPending ? (
          <p role="status" className="text-sm text-text-muted">Searching…</p>
        ) : found.data?.length === 0 ? (
          <p className="text-sm text-text-muted">{canWrite ? 'No artist matches. Create it below.' : 'No artist matches.'}</p>
        ) : (
          <ul className="space-y-2">
            {found.data?.map((artist) => (
              <li key={artist.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-glass-border p-3">
                <div className="min-w-0">
                  <p className="break-words text-sm text-text-primary">{artist.name}</p>
                  {artist.label && <p className="break-words text-xs text-text-secondary">{artist.label}</p>}
                  <p className="text-xs text-text-muted">
                    {artist.verified === false ? 'Unverified. ' : ''}
                    {artist.linkCount === 0 ? 'No links.' : `${Object.keys(artist.links).join(', ')}.`}
                  </p>
                </div>
                <Button size="sm" variant="secondary" disabled={!canWrite} title={canWrite ? undefined : reason} aria-label={`Edit ${artistTitle(artist)}`} onClick={(e) => startEdit(artist, e.currentTarget)}>
                  Edit
                </Button>
                {editing?.id === artist.id && editForm}
              </li>
            ))}
          </ul>
        )}
        {found.data?.length === SEARCH_LIMIT && (
          <p className="text-xs text-text-muted">Showing the first {SEARCH_LIMIT}. Search by full name to narrow.</p>
        )}
      </section>

      <section aria-labelledby="manage-artists-match" className="space-y-3">
        <h3 id="manage-artists-match" className="type-subheading text-text-primary">Match names</h3>
        <form onSubmit={(e) => void match(e)} className="space-y-2">
          <textarea aria-label="Artist names, one per line" value={names} onChange={(e) => {
            setNames(e.target.value);
            setMatches(null);
          }} rows={3} className={INPUT_CLASS} placeholder="One name per line" aria-describedby="manage-artists-match-hint" />
          <p id="manage-artists-match-hint" className="text-xs text-text-muted">
            {nameCount} of {MAX_MATCH_NAMES} names.{nameCount > MAX_MATCH_NAMES ? ` Only the first ${MAX_MATCH_NAMES} are matched.` : ''}
          </p>
          <Button size="sm" type="submit" variant="secondary" isLoading={busy} disabled={nameCount === 0}>Match</Button>
        </form>
        {matches && (
          <>
          <p ref={matchResultsRef} role="status" className="text-sm text-text-secondary">
            {matches.length} matched, {matches.filter((m) => m.outcome === 'new').length} new
          </p>
          <ul className="space-y-1 text-sm text-text-primary">
            {matches.map((m, i) => (
              <li key={`${m.name}-${i}`}>
                {m.name}: {MATCH_TEXT[m.outcome]}
                {m.candidates.length > 0 && ` (${m.candidates.map((c) => artistTitle(c)).join(', ')})`}
                {m.outcome === 'new' && canWrite && (
                  <button type="button" onClick={() => fillCreateName(m.name)} className="ml-2 inline-flex min-h-11 items-center text-accent-aqua underline">
                    Create {m.name}
                  </button>
                )}
                {m.outcome === 'pick' && (
                  <button
                    type="button"
                    onClick={() => {
                      setQ(m.name);
                      setSubmitted(m.name);
                    }}
                    className="ml-2 inline-flex min-h-11 items-center text-accent-aqua underline"
                  >
                    Search {m.name}
                  </button>
                )}
              </li>
            ))}
          </ul>
          </>
        )}
      </section>

      <section aria-labelledby="manage-artists-create" className="space-y-3">
        <h3 id="manage-artists-create" className="type-subheading text-text-primary">Create an artist</h3>
        <form aria-label="Create an artist" noValidate onSubmit={(e) => void create(e)} className="space-y-2">
          <label className="flex flex-col gap-1 text-xs text-text-muted">
            <span>
              Name <span aria-hidden="true">(required)</span>
            </span>
            <input ref={createNameRef} value={newName} onChange={(e) => setNewName(e.target.value)} required maxLength={300} disabled={!canWrite} aria-invalid={!!createNameError || undefined} aria-describedby={createNameError ? 'manage-artist-create-name-error' : undefined} className={INPUT_CLASS} />
            {createNameError && <FieldError id="manage-artist-create-name-error" text={createNameError} />}
          </label>
          <label className="flex flex-col gap-1 text-xs text-text-muted">
            Note, only if another artist has this name
            <input value={newLabel} onChange={(e) => setNewLabel(e.target.value)} maxLength={200} disabled={!canWrite} className={INPUT_CLASS} />
          </label>
          <label className="flex flex-col gap-1 text-xs text-text-muted">
            Link (optional)
            <input type="url" inputMode="url" value={newLink} onChange={(e) => setNewLink(e.target.value)} maxLength={500} disabled={!canWrite} aria-invalid={!!createLinkError || undefined} aria-describedby={createLinkError ? 'manage-artist-create-link-error' : undefined} className={INPUT_CLASS} placeholder="https://" />
            {createLinkError && <FieldError id="manage-artist-create-link-error" text={createLinkError} />}
          </label>
          <Button size="sm" type="submit" isLoading={busy} disabled={!canWrite || !newName.trim()} title={canWrite ? undefined : reason}>Create</Button>
        </form>
      </section>

      <section aria-labelledby="manage-artists-suggestions" className="space-y-3">
        <h3 id="manage-artists-suggestions" className="type-subheading text-text-primary">Changes you sent to Festie</h3>
        {suggestions.isError ? (
          <EmptyState headingLevel={3} illustration="loadError" compact title="Couldn't load your suggestions" description={mapErrorToUserMessage(suggestions.error, 'Check your connection, then try again.')} cta={{ label: RETRY_LABEL, onClick: () => void suggestions.refetch() }} />
        ) : suggestions.isPending ? (
          <p role="status" className="text-sm text-text-muted">Loading your suggestions…</p>
        ) : suggestions.data?.length === 0 ? (
          <p className="text-sm text-text-muted">No suggestions yet. A change to an artist that other festivals share appears here.</p>
        ) : (
          <ul className="space-y-2">
            {(showAllSuggestions ? suggestions.data : suggestions.data?.slice(0, SUGGESTIONS_SHOWN))?.map((s, i) => (
              <li
                key={s.id}
                ref={showAllSuggestions && i === SUGGESTIONS_SHOWN ? firstNewSuggestion : undefined}
                tabIndex={-1}
                className="rounded-xl border border-glass-border p-3 text-sm text-text-primary focus-visible:outline-2 focus-visible:outline-accent-aqua"
              >
                <p>
                  {s.artistName}{' '}
                  <span className={`rounded-full border px-2 py-0.5 text-xs ${STATUS_CHIP[s.status]}`}>{STATUS_TEXT[s.status]}</span>
                  {day(s.createdAt) && ` (sent ${day(s.createdAt)})`}
                </p>
                <p className="text-xs text-text-muted">{describeSuggestedChanges(s.changes).join('. ')}.</p>
                {s.note && <p className="text-xs text-text-secondary">Festie says: {s.note}</p>}
              </li>
            ))}
          </ul>
        )}
        {!showAllSuggestions && (suggestions.data?.length ?? 0) > SUGGESTIONS_SHOWN && (
          <Button size="sm" variant="secondary" onClick={() => setShowAllSuggestions(true)}>
            Show more ({(suggestions.data?.length ?? 0) - SUGGESTIONS_SHOWN})
          </Button>
        )}
      </section>

      <ConfirmDialog
        open={discarding}
        onOpenChange={setDiscarding}
        title="Discard changes?"
        description="Your edits to this artist are not saved."
        confirmLabel="Discard"
        destructive
        onConfirm={() => {
          setDiscarding(false);
          setEditing(null);
        }}
      />
    </div>
  );
}
