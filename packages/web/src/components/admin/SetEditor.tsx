import { mapErrorToUserMessage } from '@festie/shared/services/api';
import Checkbox from '../ui/Checkbox';
import Select from '../ui/Select';
import Button from '../ui/Button';
import IconButton from '../ui/IconButton';
import { inputBase } from '../../lib/styles';
import { cn } from '../../lib/utils';
import { X } from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';
import { createArtist, matchArtists } from '@festie/shared/services';
import { MAX_ARTISTS_PER_SET } from '@festie/shared/constants';
import { useCanMatchArtists } from './festivalModeContext';
import type { ArtistCandidate } from '@festie/shared/services';
import {
  artistNamesOf,
  joinArtistNames,
  platformLabel,
  setEngagementLabel,
  startsAfterMidnight,
  withArtistNames,
} from '@festie/shared/utils';
import type { Artist } from '@festie/shared/types';
import ArtistSlotMatch from './ArtistSlotMatch';
import type { SlotMatch } from './ArtistSlotMatch';


export interface SetRow {
  id: string;
  artist?: string;
  stageId?: string;
  startTime?: string | null;
  endTime?: string | null;
  artists?: Artist[];
  [key: string]: unknown;
}

export interface Stage {
  id: string;
  name: string;
  color: string;
}

interface SetEditorProps {
  set: SetRow;
  dayLabel?: string;
  stages: Stage[];
  separator?: string;
  /** Handlers take the set id last, so a parent can pass one stable function to every row. */
  onSetArtists: (artists: Artist[], setId: string) => void;
  /** Picks and reminders for this set; absent when it has neither. */
  engagement?: { picks: number; reminders: number };
  /** True once engagement has loaded for the festival. */
  showEngagement?: boolean;
  onField: (field: string, value: string | null, setId: string) => void;
  onRemove: (setId: string) => void;
  selected?: boolean;
  onToggleSelect?: (setId: string) => void;
  issues?: string[];
  /** Fields (target.field) the issues name, so the matching input gets aria-invalid. */
  issueFields?: string[];
  status?: 'new' | 'changed' | null;
  /** An organizer has no Artists tab, so the links hint says to ask Festie. */
  organizer?: boolean;
}

/**
 * Edits one set row (artists, stage, startTime, endTime) inside a day.
 * A B2B set holds up to 8 artists; each keeps its own id, links and photo by index.
 * On blur the server matches the typed name: one artist links at once ("Not this one" undoes it),
 * two or more open the picker, none leaves the name free (the save creates the artist).
 * Links are read only here: they are edited once, on the Artists tab.
 */
const FIELD_LABEL = 'flex flex-col gap-1 min-w-0';
const FIELD_CAPTION = 'text-xs text-text-muted md:sr-only';
// Off-screen rows skip style and layout until they scroll in. The clip margin keeps a focus ring at the row edge visible,
// so browsers without overflow-clip-margin keep full rendering.
const ROW_CV =
  'supports-[overflow-clip-margin:8px]:[content-visibility:auto] supports-[overflow-clip-margin:8px]:[contain-intrinsic-size:auto_9.5rem] supports-[overflow-clip-margin:8px]:[overflow-clip-margin:8px]';

function SetEditor({
  set: s,
  dayLabel,
  stages,
  separator,
  onSetArtists,
  engagement,
  showEngagement,
  onField,
  onRemove,
  selected = false,
  onToggleSelect,
  issues = [],
  issueFields = [],
  status = null,
  organizer = false,
}: SetEditorProps) {
  const invalid = (field: string) => (issueFields.includes(field) ? true : undefined);
  const [drafts, setDrafts] = useState<string[]>(() => artistNamesOf(s));
  // Names this set in the labels of its controls, so a screen reader can tell the rows apart.
  const setName = joinArtistNames(drafts, separator) || 'artist';
  const [origin, setOrigin] = useState<Artist[] | undefined>(() => s.artists);

  const [matches, setMatches] = useState<Record<number, SlotMatch>>({});
  // Artists that changed outside this row (a save trims names and links ids) replace the drafts; this row's own edits do not.
  const lastArtists = useRef(s.artists);
  useEffect(() => {
    if (s.artists === lastArtists.current) return;
    lastArtists.current = s.artists;
    setDrafts(artistNamesOf({ artist: s.artist, artists: s.artists }));
    setOrigin(s.artists);
    setMatches({});
  }, [s.artist, s.artists]);
  const canMatch = useCanMatchArtists();
  // The match answer arrives later: it must read the newest names, not the ones at blur time.
  const latest = useRef({ drafts, origin });
  latest.current = { drafts, origin };

  const changeDrafts = (next: string[], nextOrigin = origin) => {
    setDrafts(next);
    setOrigin(nextOrigin);
    const artists = withArtistNames(nextOrigin, next);
    lastArtists.current = artists;
    onSetArtists(artists, s.id);
  };

  const linkCandidate = (index: number, c: ArtistCandidate) => {
    const { drafts: names, origin: before } = latest.current;
    const picked: Artist = { id: c.id, name: c.name, links: {} };
    const nextOrigin = names.map((_, j) => (j === index ? picked : (before?.[j] ?? { name: '', links: {} })));
    changeDrafts(names.map((n, j) => (j === index ? c.name : n)), nextOrigin);
    setMatches((m) => ({ ...m, [index]: { kind: 'linked', candidate: c } }));
  };

  const matchSlot = async (index: number) => {
    const name = drafts[index]?.trim();
    if (!canMatch || !name || (origin?.[index]?.id && origin[index]?.name === name)) return;
    try {
      const [found] = await matchArtists([{ name }]);
      if (!found || latest.current.drafts[index]?.trim() !== name) return;
      if (found.outcome === 'linked' && found.candidates[0]) linkCandidate(index, found.candidates[0]);
      else if (found.outcome === 'pick') setMatches((m) => ({ ...m, [index]: { kind: 'pick', name, candidates: found.candidates } }));
    } catch (err) {
      // Offline or refused: the name stays free text and the server resolves it on save.
      console.warn('Could not match the artist name', err);
    }
  };

  const notThisOne = (index: number, match: Extract<SlotMatch, { kind: 'linked' }>) => {
    const { drafts: names, origin: before } = latest.current;
    changeDrafts(names, names.map((n, j) => (j === index ? { name: n.trim(), links: {} } : (before?.[j] ?? { name: '', links: {} }))));
    setMatches((m) => ({ ...m, [index]: { kind: 'pick', name: names[index] ?? '', candidates: [match.candidate] } }));
  };

  const createFor = async (index: number, name: string, label: string): Promise<string | null> => {
    try {
      const created = await createArtist({ name, label });
      linkCandidate(index, { id: created.id, name: created.name, label: created.label, photo: created.photo, platforms: [], lastFestival: null });
      return null;
    } catch (err) {
      return mapErrorToUserMessage(err, "Couldn't create the artist. Try again.");
    }
  };

  return (
    <div
      data-issue-key={`set:${s.id}`}
      data-issue={issues.length > 0 ? 'true' : undefined}
      className={`${ROW_CV} grid grid-cols-2 gap-2 rounded-xl border border-glass-border p-3 md:grid-cols-[auto_1fr_140px_7.5rem_7.5rem_auto] md:rounded-none md:border-0 md:p-0 ${
        status ? 'border-l-2 border-l-accent-aqua md:pl-2' : ''
      } ${issues.length > 0 ? 'ring-1 ring-accent-coral md:p-1' : ''}`}
    >
      <div className="col-span-2 flex items-center gap-2 md:col-span-1 md:flex-col md:gap-1">
        <Checkbox
          label={<span className="sr-only">{`Select ${s.artist || 'set'}`}</span>}
          className="min-w-11 justify-center"
          checked={selected}
          onChange={() => onToggleSelect?.(s.id)}
        />
        {status && <span className="text-xs text-accent-aqua">{status === 'new' ? 'New' : 'Changed'}</span>}
      </div>
      <div className={`${FIELD_LABEL} col-span-2 md:col-span-1`}>
        <span className={FIELD_CAPTION}>Artist</span>
        <div className="space-y-1">
          {drafts.map((name, i) => {
            const label = i === 0 ? 'Artist' : `B2B artist ${i + 1}`;
            const match = matches[i];
            const known = origin?.[i];
            const readOnlyLinks = known?.id && known.name === name.trim() ? Object.keys(known.links ?? {}) : [];
            return (
              <div key={i} className="space-y-1">
                <div className="flex gap-1">
                  <input
                    type="text"
                    placeholder={i === 0 ? 'Artist name' : label}
                    aria-label={label}
                    aria-invalid={i === 0 ? invalid('artist') : undefined}
                    value={name}
                    onChange={(e) => {
                      setMatches((m) => {
                        const { [i]: _gone, ...rest } = m;
                        return rest;
                      });
                      changeDrafts(drafts.map((d, j) => (j === i ? e.target.value : d)));
                    }}
                    onBlur={() => void matchSlot(i)}
                    className={cn(inputBase,'flex-1 min-w-0 px-2 py-1.5')}
                  />
                  {i > 0 && (
                    <IconButton
                      variant="danger"
                      icon={<X className="h-4 w-4" aria-hidden="true" />}
                      label={`Remove ${name.trim() || 'artist'}`}
                      onClick={() => {
                        setMatches({});
                        changeDrafts(
                          drafts.filter((_, j) => j !== i),
                          origin?.filter((_, j) => j !== i),
                        );
                      }}
                    />
                  )}
                </div>
                {match && (
                  <ArtistSlotMatch
                    name={name.trim()}
                    match={match}
                    onPick={(c) => linkCandidate(i, c)}
                    onNotThisOne={() => match.kind === 'linked' && notThisOne(i, match)}
                    onCreate={(note) => createFor(i, name.trim(), note)}
                  />
                )}
                {readOnlyLinks.length > 0 && !match && (
                  <p className="text-xs text-text-muted">
                    {readOnlyLinks.map(platformLabel).join(', ')}. {organizer ? 'Ask Festie to change links.' : 'Edit links on the Artists tab.'}
                  </p>
                )}
              </div>
            );
          })}
          {drafts.length < MAX_ARTISTS_PER_SET && (
            <button
              type="button"
              onClick={() => changeDrafts([...drafts, ''])}
              className="min-h-11 px-2 text-xs text-accent-aqua hover:underline"
            >
              + B2B artist
            </button>
          )}
        </div>
      </div>
      <label className={`${FIELD_LABEL} col-span-2 md:col-span-1`}>
        <span className={FIELD_CAPTION}>Stage</span>
        <Select
          value={s.stageId || ''}
          aria-label={`Stage for ${setName}`}
          aria-invalid={invalid('stageId')}
          onChange={(e) => onField('stageId', e.target.value, s.id)}
          className="w-auto"
        >
          <option value="">— Stage —</option>
          {stages.map((st) => (
            <option key={st.id} value={st.id}>
              {st.name || st.id}
            </option>
          ))}
        </Select>
      </label>
      <label className={`${FIELD_LABEL} col-span-1`}>
        <span className={FIELD_CAPTION}>Start</span>
        <input
          type="time"
          aria-label={`Start time for ${setName}`}
          aria-invalid={invalid('startTime')}
          value={s.startTime && s.startTime !== 'TBA' ? s.startTime : ''}
          onChange={(e) => onField('startTime', e.target.value || 'TBA', s.id)}
          className={cn(inputBase,'w-full min-w-0 px-1.5 py-1.5')}
        />
      </label>
      <label className={`${FIELD_LABEL} col-span-1`}>
        <span className={FIELD_CAPTION}>End</span>
        <input
          type="time"
          aria-label={`End time for ${setName}`}
          aria-invalid={invalid('endTime')}
          value={s.endTime && s.endTime !== 'TBA' ? s.endTime : ''}
          onChange={(e) => onField('endTime', e.target.value || null, s.id)}
          className={cn(inputBase,'w-full min-w-0 px-1.5 py-1.5')}
        />
      </label>
      <Button
        variant="danger"
        size="sm"
        aria-label={`Remove set: ${setName}`}
        onClick={() => onRemove(s.id)}
        className="col-span-2 md:col-span-1"
      >
        Remove
      </Button>
      {issues.length > 0 && (
        <div className="col-span-full space-y-0.5">
          {issues.map((m, i) => (
            <p key={i} className="text-xs text-text-danger">
              {m}
            </p>
          ))}
        </div>
      )}
      {startsAfterMidnight(s.startTime) && (
        <p className="col-span-full text-xs text-text-muted">
          After midnight. Shows as part of {dayLabel || "this day's"} night.
        </p>
      )}
      {showEngagement && (
        <p className="col-span-full text-xs text-text-muted">
          {setEngagementLabel(engagement ?? { picks: 0, reminders: 0 })}
        </p>
      )}
    </div>
  );
}

// Rows re-render only when their own props change: the parent passes stable handlers, so one keystroke costs one row.
export default memo(SetEditor);
