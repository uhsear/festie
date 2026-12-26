import React, { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { mapErrorToUserMessage } from '@festie/shared/services/api';
import {
  artistChangedText,
  artistDraftChanges,
  artistDraftClash,
  artistTitle,
  changedArtistFrom,
  rebaseArtistDraft,
  typedDuringArtistSave,
  type AdminArtistRow,
  type ArtistMatchResult,
} from '@festie/shared/services/adminArtists';
import { describeSuggestedChanges } from '@festie/shared/services/adminArtistSuggestions';
import {
  canEditOrgFestival,
  createManageArtist,
  fetchManageArtistSuggestions,
  isWebAddress,
  matchManageArtists,
  searchManageArtists,
  updateManageArtist,
  type ManageOrganization,
} from '@festie/shared/services/organizer';
import { localShortDate } from '@festie/shared/utils/format';
import { useToast } from '../../lib/toastContext';
import Button from '../ui/Button';
import ConfirmDialog from '../ui/ConfirmDialog';
import EmptyState from '../ui/EmptyState';
import { INPUT_CLASS } from '../admin/adminStyles';
import { LEAVE_COPY } from '@festie/shared/constants/leaveCopy';
import { MANAGE_ARTISTS_COPY as COPY } from '@festie/shared/constants/manageArtistsCopy';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';

interface Props {
  organization: ManageOrganization;
  /** Tells the page whether this screen holds unsaved text, so a tab or organization switch can ask first. */
  onDirtyChange?: (dirty: boolean) => void;
}

const FieldError = ({ id, text }: { id: string; text: string }) => (
  <span id={id} role="alert" className="text-text-danger">
    {text}
  </span>
);

const MATCH_TEXT = { linked: 'Already on Festie', pick: 'Several match. Search the name to choose', new: 'Not on Festie yet' } as const;

const SEARCH_LIMIT = 20; // the server's default page (routes/manage-artists.ts)
const MAX_MATCH_NAMES = 50;
const SUGGESTIONS_SHOWN = 10;

const EMPTY_DRAFT = { name: '', label: '', addLink: '' };

const STATUS_CHIP = {
  pending: 'border-accent-amber text-accent-amber',
  accepted: 'border-accent-aqua text-accent-aqua',
  rejected: 'border-glass-border text-text-secondary',
} as const;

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
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  // The open form and its text now. A save reads it when the answer arrives: `draft` there is the text of the moment it started.
  const form = useRef<{ typed: typeof EMPTY_DRAFT } | null>(null);
  const [busy, setBusy] = useState<'match' | 'create' | 'save' | null>(null);
  // What waits for the discard question: closing the form, or the edit of another artist.
  const [discarding, setDiscarding] = useState<(() => void) | null>(null);
  const [showAllSuggestions, setShowAllSuggestions] = useState(false);
  const [editTried, setEditTried] = useState(false);
  const [createTried, setCreateTried] = useState(false);
  const firstNewSuggestion = useRef<HTMLLIElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const createNameRef = useRef<HTMLInputElement>(null);
  const matchResultsRef = useRef<HTMLParagraphElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  // Move focus into the form when it opens and back to the Edit button when it closes.
  const editingId = editing?.id;
  useEffect(() => {
    if (editingId) return nameRef.current?.focus();
    openerRef.current?.focus();
    openerRef.current = null;
  }, [editingId]);

  // A suspended organization reads only; so does a viewer. Both see why the controls are off.
  const suspended = organization.status === 'suspended';
  const canWrite = canEditOrgFestival(organization.role) && !suspended;
  const reason = suspended ? COPY.suspendedNote : COPY.viewerNote;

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
    setBusy('match');
    try {
      setMatches(await matchManageArtists(items));
    } catch (err) {
      toastError(err, "Couldn't match the names. Try again.");
    } finally {
      setBusy(null);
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
    if (!newName.trim() || (newLink.trim() && !isWebAddress(newLink.trim()))) return;
    setBusy('create');
    try {
      const artist = await createManageArtist(
        { name: newName.trim(), ...(newLabel.trim() && { label: newLabel.trim() }), ...(newLink.trim() && { link: newLink.trim() }) },
        organization.id,
      );
      toast(COPY.created(artistTitle(artist)), 'success');
      // Text typed while this ran stays.
      setNewName((now) => (now === newName ? '' : now));
      setNewLabel((now) => (now === newLabel ? '' : now));
      setNewLink((now) => (now === newLink ? '' : now));
      setCreateTried(false);
      setMatches(null);
      await refresh();
    } catch (err) {
      toastError(err, COPY.createFailed);
    } finally {
      setBusy(null);
    }
  };

  const type = (patch: Partial<typeof EMPTY_DRAFT>) => {
    if (!form.current) return;
    form.current.typed = { ...form.current.typed, ...patch };
    setDraft(form.current.typed);
  };

  const closeForm = () => {
    form.current = null;
    setEditing(null);
    setDiscarding(null);
  };

  const startEdit = (artist: AdminArtistRow, opener: HTMLElement) => {
    openerRef.current = opener;
    form.current = { typed: EMPTY_DRAFT };
    type({ name: artist.name, label: artist.label });
    setEditTried(false);
    setEditing(artist);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setEditTried(true);
    if (!draft.name.trim() || (draft.addLink.trim() && !isWebAddress(draft.addLink.trim()))) return;
    const changes = artistDraftChanges(editing, { ...draft, removed: [] });
    if (Object.keys(changes).length === 0) return toast(COPY.nothingChanged, 'info');
    setBusy('save');
    const sentForm = form.current;
    try {
      const result = await updateManageArtist(editing.id, editing.updatedAt, changes, organization.id);
      const saved = result.status === 'saved' ? { ...editing, ...result.artist } : editing;
      const stillOpen = form.current === sentForm ? sentForm : null;
      const more = stillOpen && typedDuringArtistSave(editing, stillOpen.typed, draft, saved);
      const message = result.status === 'suggested' ? result.message : COPY.saved(result.festivalsUpdated);
      toast(more ? `${message} ${COPY.typedDuringSave}` : message, 'success');
      // Without signal the refresh below waits, and the next edit of this row must start from the version just saved.
      if (result.status === 'saved') {
        queryClient.setQueriesData<AdminArtistRow[]>({ queryKey: ['manage', 'artists'] }, (rows) =>
          rows?.map((row) => (row.id === editing.id ? { ...row, ...result.artist } : row)),
        );
      }
      if (more) {
        type(more);
        setEditing(saved);
      } else if (stillOpen) closeForm();
      await refresh();
    } catch (err) {
      if ((err as { code?: string })?.code === 'ARTIST_CHANGED') {
        const fresh = changedArtistFrom(err);
        const stillOpen = form.current === sentForm ? sentForm : null;
        if (fresh && stillOpen) {
          // Keep the typed changes and reopen on the current row, so they are not lost.
          const current = stillOpen.typed;
          toast(artistChangedText(fresh, artistDraftClash(current, editing, fresh)), 'warning');
          type(rebaseArtistDraft(current, editing, fresh));
          setEditing({ ...editing, ...fresh });
        } else {
          toastError(err, COPY.saveReload);
          if (stillOpen) closeForm();
        }
        await refresh();
      } else {
        toastError(err, COPY.saveFailed);
      }
    } finally {
      setBusy(null);
    }
  };

  const dirty = !!editing && (draft.name.trim() !== editing.name || draft.label.trim() !== editing.label || draft.addLink.trim() !== '');

  /** Runs `next` at once when the form holds no typed text, and after the discard question when it does. */
  const orAsk = (next: () => void) => (dirty ? setDiscarding(() => next) : next());

  const draftsOpen = dirty || names.trim() !== '' || newName.trim() !== '' || newLabel.trim() !== '' || newLink.trim() !== '';
  useEffect(() => {
    onDirtyChange?.(draftsOpen);
    return () => onDirtyChange?.(false);
  }, [draftsOpen, onDirtyChange]);

  // Native bubbles are not persistent and iOS Safari skips some, so these forms check themselves (noValidate).
  const editNameError = editTried && !draft.name.trim() ? COPY.nameError : '';
  const editLinkError = editTried && draft.addLink.trim() && !isWebAddress(draft.addLink.trim()) ? COPY.linkError : '';
  const createNameError = createTried && !newName.trim() ? COPY.nameError : '';
  const createLinkError = createTried && newLink.trim() && !isWebAddress(newLink.trim()) ? COPY.linkError : '';

  // The running button stays focusable (isLoading); only the other two get a native disabled.
  const otherRuns = (action: typeof busy) => busy !== null && busy !== action;

  // The open form stays in view when a search, a rename or a failed load takes its row off the list.
  const listed = (!found.isError && found.data) || [];
  const rows = editing && !listed.some((artist) => artist.id === editing.id) ? [editing, ...listed] : listed;

  const editForm = editing && (
    <form aria-label={COPY.editA11y(artistTitle(editing))} noValidate onSubmit={(e) => void save(e)} className="w-full space-y-3 rounded-xl border border-accent-aqua p-3">
      <label className="flex flex-col gap-1 text-xs text-text-muted">
        <span>
          Name <span aria-hidden="true">(required)</span>
        </span>
        <input ref={nameRef} required value={draft.name} onChange={(e) => type({ name: e.target.value })} maxLength={300} aria-invalid={!!editNameError || undefined} aria-describedby={editNameError ? 'manage-artist-edit-name-error' : undefined} className={INPUT_CLASS} />
        {editNameError && <FieldError id="manage-artist-edit-name-error" text={editNameError} />}
      </label>
      <label className="flex flex-col gap-1 text-xs text-text-muted">
        {COPY.editLabelField}
        <input value={draft.label} onChange={(e) => type({ label: e.target.value })} maxLength={200} className={INPUT_CLASS} />
      </label>
      <label className="flex flex-col gap-1 text-xs text-text-muted">
        {COPY.addLink}
        <input type="url" inputMode="url" value={draft.addLink} onChange={(e) => type({ addLink: e.target.value })} maxLength={500} aria-invalid={!!editLinkError || undefined} aria-describedby={editLinkError ? 'manage-artist-edit-link-error' : undefined} className={INPUT_CLASS} placeholder={COPY.linkPlaceholder} />
        {editLinkError && <FieldError id="manage-artist-edit-link-error" text={editLinkError} />}
      </label>
      <p className="text-xs text-text-muted">{COPY.reviewNote}</p>
      <div className="flex gap-2">
        <Button size="sm" type="submit" isLoading={busy === 'save'} disabled={otherRuns('save') || !canWrite}>{COPY.save}</Button>
        <Button size="sm" type="button" variant="secondary" onClick={() => orAsk(closeForm)}>{COPY.cancel}</Button>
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
        <h3 id="manage-artists-find" className="type-subheading text-text-primary">{COPY.findHeading}</h3>
        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            setSubmitted(q.trim());
          }}
          className="flex gap-2"
        >
          <input aria-label={COPY.searchLabel} value={q} onChange={(e) => setQ(e.target.value)} maxLength={100} className={INPUT_CLASS} placeholder={COPY.searchPlaceholder} />
          <Button size="sm" type="submit" variant="secondary" isLoading={found.isFetching}>Search</Button>
        </form>
        {found.isError ? (
          <EmptyState headingLevel={3} illustration="loadError" compact title={COPY.searchError.title} description={mapErrorToUserMessage(found.error, COPY.searchError.fallback)} cta={{ label: RETRY_LABEL, onClick: () => void found.refetch() }} />
        ) : found.isPending ? (
          <p role="status" className="text-sm text-text-muted">{COPY.searching}</p>
        ) : listed.length === 0 ? (
          <p className="text-sm text-text-muted">{canWrite ? COPY.noMatchCanCreate : COPY.noMatch}</p>
        ) : null}
        {rows.length > 0 && (
          <ul className="space-y-2">
            {rows.map((artist) => (
              <li key={artist.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-glass-border p-3">
                <div className="min-w-0">
                  <p className="break-words text-sm text-text-primary">{artist.name}</p>
                  {artist.label && <p className="break-words text-xs text-text-secondary">{artist.label}</p>}
                  <p className="text-xs text-text-muted">
                    {artist.verified === false ? COPY.unverified : ''}
                    {artist.linkCount === 0 ? COPY.noLinks : `${Object.keys(artist.links).join(', ')}.`}
                  </p>
                </div>
                <Button size="sm" variant="secondary" disabled={!canWrite || (busy === 'save' && !!editing)} title={canWrite ? undefined : reason} aria-label={COPY.editA11y(artistTitle(artist))} onClick={({ currentTarget }) => orAsk(() => startEdit(artist, currentTarget))}>
                  {COPY.edit}
                </Button>
                {editing?.id === artist.id && editForm}
              </li>
            ))}
          </ul>
        )}
        {found.data?.length === SEARCH_LIMIT && (
          <p className="text-xs text-text-muted">{COPY.limit(SEARCH_LIMIT)}</p>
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
          <Button size="sm" type="submit" variant="secondary" isLoading={busy === 'match'} disabled={otherRuns('match') || nameCount === 0}>Match</Button>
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
        <h3 id="manage-artists-create" className="type-subheading text-text-primary">{COPY.createHeading}</h3>
        <form aria-label={COPY.createHeading} noValidate onSubmit={(e) => void create(e)} className="space-y-2">
          <label className="flex flex-col gap-1 text-xs text-text-muted">
            <span>
              Name <span aria-hidden="true">(required)</span>
            </span>
            <input ref={createNameRef} value={newName} onChange={(e) => setNewName(e.target.value)} required maxLength={300} disabled={!canWrite} aria-invalid={!!createNameError || undefined} aria-describedby={createNameError ? 'manage-artist-create-name-error' : undefined} className={INPUT_CLASS} />
            {createNameError && <FieldError id="manage-artist-create-name-error" text={createNameError} />}
          </label>
          <label className="flex flex-col gap-1 text-xs text-text-muted">
            {COPY.createLabelField}
            <input value={newLabel} onChange={(e) => setNewLabel(e.target.value)} maxLength={200} disabled={!canWrite} className={INPUT_CLASS} />
          </label>
          <label className="flex flex-col gap-1 text-xs text-text-muted">
            {COPY.createLink}
            <input type="url" inputMode="url" value={newLink} onChange={(e) => setNewLink(e.target.value)} maxLength={500} disabled={!canWrite} aria-invalid={!!createLinkError || undefined} aria-describedby={createLinkError ? 'manage-artist-create-link-error' : undefined} className={INPUT_CLASS} placeholder={COPY.linkPlaceholder} />
            {createLinkError && <FieldError id="manage-artist-create-link-error" text={createLinkError} />}
          </label>
          <Button size="sm" type="submit" isLoading={busy === 'create'} disabled={otherRuns('create') || !canWrite || !newName.trim()} title={canWrite ? undefined : reason}>{COPY.create}</Button>
        </form>
      </section>

      <section aria-labelledby="manage-artists-suggestions" className="space-y-3">
        <h3 id="manage-artists-suggestions" className="type-subheading text-text-primary">{COPY.suggestionsHeading}</h3>
        {suggestions.isError ? (
          <EmptyState headingLevel={3} illustration="loadError" compact title={COPY.suggestionsError.title} description={mapErrorToUserMessage(suggestions.error, COPY.suggestionsError.fallback)} cta={{ label: RETRY_LABEL, onClick: () => void suggestions.refetch() }} />
        ) : suggestions.isPending ? (
          <p role="status" className="text-sm text-text-muted">{COPY.suggestionsLoading}</p>
        ) : suggestions.data?.length === 0 ? (
          <p className="text-sm text-text-muted">{COPY.suggestionsEmpty}</p>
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
                  <span className={`rounded-full border px-2 py-0.5 text-xs ${STATUS_CHIP[s.status]}`}>{COPY.status[s.status]}</span>
                  {localShortDate(s.createdAt) && COPY.sent(localShortDate(s.createdAt))}
                </p>
                <p className="text-xs text-text-muted">{describeSuggestedChanges(s.changes).join('. ')}.</p>
                {s.note && <p className="text-xs text-text-secondary">{COPY.festieSays(s.note)}</p>}
              </li>
            ))}
          </ul>
        )}
        {!showAllSuggestions && (suggestions.data?.length ?? 0) > SUGGESTIONS_SHOWN && (
          <Button size="sm" variant="secondary" onClick={() => setShowAllSuggestions(true)}>
            {COPY.showMore((suggestions.data?.length ?? 0) - SUGGESTIONS_SHOWN)}
          </Button>
        )}
      </section>

      <ConfirmDialog
        open={discarding !== null}
        onOpenChange={(open) => !open && setDiscarding(null)}
        title={LEAVE_COPY.title}
        description={LEAVE_COPY.body({ name: editing ? artistTitle(editing) : '' })}
        cancelLabel={LEAVE_COPY.stay}
        confirmLabel={LEAVE_COPY.discard}
        destructive
        onConfirm={() => {
          setDiscarding(null);
          discarding?.();
        }}
      />
    </div>
  );
}
