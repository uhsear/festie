import React, { useEffect, useMemo, useRef, useState } from 'react';
import Checkbox from '../ui/Checkbox';
import { Plus } from 'lucide-react';
import {
  describeShiftResult,
  filterLineup,
  groupIssues,
  issueKey,
  joinArtistNames,
  defaultStageColor,
  listTimeZones,
  otherEditions,
  seriesIdsIn,
  shiftSetTimes,
  slugifySeriesInput,
  suggestSeriesId,
  timeZoneChoices,
} from '@festie/shared/utils';
import { colors } from '@festie/shared/tokens';
import type { FestivalIssue, SeriesFestival } from '@festie/shared/utils';
import type { Artist } from '@festie/shared/types';
import type { LineupDraft } from '@festie/shared/utils';
import type { LineupInterestCounts, SetEngagementMap } from '@festie/shared/services';
import { useToast } from '../../lib/toastContext';
import ConfirmDialog from '../ui/ConfirmDialog';
import AnnouncedNames from './AnnouncedNames';
import SetTimeReleasePanel from './SetTimeReleasePanel';
import DayEditor, { Day } from './DayEditor';
import { Stage } from './SetEditor';

export interface Festival {
  id?: string;
  name?: string;
  location?: string;
  startDate?: string;
  endDate?: string;
  b2bSeparator?: string;
  /** Optional IANA zone — anchors set status + reminders in the festival's zone. */
  timeZone?: string | null;
  /** Links editions of one recurring festival. */
  seriesId?: string | null;
  updatedAt?: string;
  stages?: Stage[];
  days?: Day[];
  /** The announced lineup. Absent from a festival that a pre-lineup server sent. */
  lineup?: LineupDraft[];
  [key: string]: unknown;
}

interface FestivalEditFormProps {
  formData: Partial<Festival>;
  setFormData: (next: Partial<Festival>) => void;
  editingId: string | null;
  notifyPickers: boolean;
  onNotifyPickersChange: (v: boolean) => void;
  initialExpandedDays?: Set<string>;
  changes: { total: number; changedSetIds: Set<string>; newSetIds: Set<string> };
  issues: FestivalIssue[];
  saving: boolean;
  /** The last save stored a weak geocode match for the venue. */
  venueGuessed?: boolean;
  /** Days as last saved, for the lineup's save-summary checks. */
  savedDays?: Day[];
  /** The lineup as last saved, so the save summary can count marks on entries a save removes. */
  savedLineup?: LineupDraft[];
  /** Picks and reminders per set id; undefined until loaded. */
  engagement?: SetEngagementMap;
  engagementError?: boolean;
  /** The admin festival list. It feeds the series picker. */
  festivals?: ReadonlyArray<SeriesFestival>;
  /** Marks per announced act, for the "N marked" figure on each lineup row. Absent until loaded. */
  interestCounts?: LineupInterestCounts;
  /**
   * `organizer` is the /manage editor of an organization member (plan-v3 5.5): no series, no set-time releases,
   * and the alert checkbox gives way to the reason attendee alerts wait.
   */
  mode?: 'admin' | 'organizer';
  /** A verified organization's member: the alert checkbox shows, because its save alerts at once. */
  alertsOn?: boolean;
  /** A viewer reads the form but cannot change it: every input is disabled and the save buttons are gone. */
  readOnly?: boolean;
  /** The server refuses a name or location change on a live festival of an unverified organization: lock both inputs. */
  identityLocked?: boolean;
  onSave: () => void;
  /** Edit mode: reset to the loaded festival. */
  onDiscard: () => void;
  /** Leave the editor. */
  onCancel: () => void;
}

const ERROR_RING = 'ring-2 ring-accent-coral';
const NEW_SERIES = '__new__';
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * Edit form for a festival's top-level fields plus its stages and days.
 *
 * Delegates per-day rendering (including artists) to DayEditor, and per-set
 * editing to SetEditor. Pure presentation over the parent's formData state —
 * API calls live in AdminFestivals.
 */
export default function FestivalEditForm({
  formData,
  setFormData,
  editingId,
  notifyPickers,
  onNotifyPickersChange,
  initialExpandedDays,
  changes,
  issues,
  saving,
  venueGuessed,
  savedDays,
  savedLineup,
  engagement,
  engagementError,
  festivals = [],
  interestCounts,
  mode = 'admin',
  alertsOn = false,
  readOnly = false,
  identityLocked = false,
  onSave,
  onDiscard,
  onCancel,
}: FestivalEditFormProps) {
  const organizer = mode === 'organizer';
  const { toast } = useToast();
  const rootRef = useRef<HTMLDivElement>(null);
  const actionBarRef = useRef<HTMLDivElement>(null);
  const [expandedDays, setExpandedDays] = useState<Set<string>>(initialExpandedDays ?? new Set());
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [shiftMinutes, setShiftMinutes] = useState('30');
  const [newSeries, setNewSeries] = useState(false);
  // The set just added: its new row is first in a long list, so the Artist input takes focus and scrolls into view.
  const focusSetId = useRef<string | null>(null);
  const focusKey = useRef<string | null>(null);
  // A day or stage that still holds sets is removed only after the admin confirms.
  const [pendingRemove, setPendingRemove] = useState<{ title: string; description: string; run: () => void } | null>(null);

  // Other festivals only: this one's own saved id must not count as a second edition.
  const otherFestivals = useMemo(() => festivals.filter((f) => f.id !== editingId), [festivals, editingId]);
  const seriesOptions = useMemo(() => {
    const ids = seriesIdsIn(otherFestivals);
    return formData.seriesId && !ids.includes(formData.seriesId) ? [...ids, formData.seriesId].sort() : ids;
  }, [otherFestivals, formData.seriesId]);
  const siblings = otherEditions(otherFestivals, formData.seriesId, editingId);
  const suggestedSeries = suggestSeriesId(formData.name ?? '');
  const mistypedSeries =
    !!formData.seriesId &&
    siblings.length === 0 &&
    suggestedSeries !== formData.seriesId &&
    seriesIdsIn(otherFestivals).includes(suggestedSeries);
  const handleSeriesSelect = (value: string) => {
    const creating = value === NEW_SERIES;
    setNewSeries(creating);
    setFormData({ ...formData, seriesId: creating ? suggestedSeries || null : value || null });
  };

  // Resolve index-only targets to ids so every row finds its messages under one key.
  const resolved = useMemo(
    () =>
      issues.map((i) => {
        const t = i.target;
        if (t.kind === 'set' && !t.setId) {
          const id = formData.days?.[t.dayIndex ?? -1]?.sets?.[t.setIndex ?? -1]?.id;
          return id ? { ...i, target: { ...t, setId: id } } : i;
        }
        if (t.kind === 'stage' && !t.stageId) {
          const id = formData.stages?.[t.stageIndex ?? -1]?.id;
          return id ? { ...i, target: { ...t, stageId: id } } : i;
        }
        return i;
      }),
    [issues, formData.days, formData.stages],
  );
  const byKey = useMemo(() => groupIssues(resolved), [resolved]);
  const fieldsBySet = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const i of resolved) {
      const { kind, setId, field } = i.target;
      if (kind === 'set' && setId && field) m.set(setId, [...(m.get(setId) ?? []), field]);
    }
    return m;
  }, [resolved]);
  const dayHasIssue = (day: Day, index: number) =>
    byKey.has(`day:${index}`) || (day.sets || []).some((st) => byKey.has(`set:${st.id}`));

  // Publish the sticky Save/Cancel bar height so the toast stack sits above it instead of covering Save.
  useEffect(() => {
    const el = actionBarRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const h = entries[0]?.borderBoxSize?.[0]?.blockSize ?? entries[0]?.contentRect?.height ?? 0;
      document.documentElement.style.setProperty('--sticky-bar-h', `${h}px`);
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      document.documentElement.style.removeProperty('--sticky-bar-h');
    };
  }, []);

  useEffect(() => {
    const key = focusKey.current;
    if (!key) return;
    const input = rootRef.current?.querySelector<HTMLInputElement>(`[data-issue-key="${key}"] input[type="text"]`);
    if (!input) return;
    focusKey.current = null;
    input.focus();
    input.scrollIntoView?.({ block: 'center' });
  }, [formData]);

  useEffect(() => {
    const id = focusSetId.current;
    if (!id) return;
    const input = rootRef.current?.querySelector<HTMLInputElement>(`[data-issue-key="set:${id}"] input[type="text"]`);
    if (!input) return;
    focusSetId.current = null;
    input.focus();
    input.scrollIntoView?.({ block: 'center' });
  }, [formData]);

  useEffect(() => {
    if (issues.length === 0) return;
    rootRef.current?.querySelector('[data-issue="true"]')?.scrollIntoView?.({ block: 'center' });
  }, [issues]);

  const jumpToIssue = (issue: FestivalIssue) => {
    const t = resolved[issues.indexOf(issue)]?.target ?? issue.target;
    const day =
      t.kind === 'day'
        ? formData.days?.[t.dayIndex ?? -1]
        : t.kind === 'set'
          ? (formData.days?.find((d) => (d.sets || []).some((st) => st.id === t.setId)) ??
            formData.days?.[t.dayIndex ?? -1])
          : undefined;
    if (day) setExpandedDays((prev) => new Set(prev).add(day.id));
    const key = issueKey(t);
    setTimeout(() => {
      const el = rootRef.current?.querySelector<HTMLElement>(`[data-issue-key="${key}"]`);
      el?.scrollIntoView?.({ block: 'center' });
      el?.querySelector<HTMLElement>('input, select')?.focus();
    }, 0);
  };

  const toggleDayExpanded = (dayId: string) => {
    setExpandedDays((prev) => {
      const next = new Set(prev);
      if (next.has(dayId)) next.delete(dayId);
      else next.add(dayId);
      return next;
    });
  };

  // ── Stages ────────────────────────────────────────────────────
  const handleAddStage = () => {
    const id = `stage-${Date.now()}`;
    focusKey.current = `stage:${id}`;
    setFormData({
      ...formData,
      stages: [...(formData.stages || []), { id, name: '', color: organizer ? defaultStageColor(formData.stages?.length ?? 0) : colors.stage.fallback }],
    });
  };

  const handleRemoveStage = (stageId: string) => {
    const stage = formData.stages?.find((s) => s.id === stageId);
    const used = (formData.days || []).reduce((n, d) => n + (d.sets || []).filter((x) => x.stageId === stageId).length, 0);
    const run = () => setFormData({ ...formData, stages: formData.stages?.filter((s) => s.id !== stageId) });
    if (used === 0) return run();
    setPendingRemove({
      title: `Remove ${stage?.name.trim() || 'this stage'}?`,
      description: `${used === 1 ? '1 set is' : `${used} sets are`} on this stage. Pick a new stage for ${used === 1 ? 'it' : 'them'} before you save.`,
      run,
    });
  };

  const handleStageName = (index: number, value: string) => {
    const updated = (formData.stages || []).map((s, i) => (i === index ? { ...s, name: value } : s));
    setFormData({ ...formData, stages: updated });
  };

  const handleStageColor = (index: number, value: string) => {
    const updated = (formData.stages || []).map((s, i) => (i === index ? { ...s, color: value } : s));
    setFormData({ ...formData, stages: updated });
  };

  // ── Days ──────────────────────────────────────────────────────
  const handleAddDay = () => {
    const id = `day-${Date.now()}`;
    focusKey.current = `day:${formData.days?.length ?? 0}`;
    setExpandedDays((prev) => new Set(prev).add(id));
    setFormData({
      ...formData,
      days: [...(formData.days || []), { id, label: '', date: '', sets: [] }],
    });
  };

  const handleRemoveDay = (dayId: string) => {
    const day = formData.days?.find((d) => d.id === dayId);
    const count = day?.sets?.length ?? 0;
    const run = () => setFormData({ ...formData, days: formData.days?.filter((d) => d.id !== dayId) });
    if (!day || count === 0) return run();
    setPendingRemove({
      title: `Remove ${day.label.trim() || 'this day'} and its ${count === 1 ? '1 set' : `${count} sets`}?`,
      description: 'Nothing is deleted until you save.',
      run,
    });
  };

  const handleDayLabel = (dayId: string, value: string) => {
    const updated = (formData.days || []).map((d) => (d.id === dayId ? { ...d, label: value } : d));
    setFormData({ ...formData, days: updated });
  };

  const handleDayDate = (dayId: string, value: string) => {
    const updated = (formData.days || []).map((d) => (d.id === dayId ? { ...d, date: value } : d));
    setFormData({ ...formData, days: updated });
  };

  // ── Sets (nested under each day) ──────────────────────────────
  const handleAddSet = (dayId: string) => {
    const newSetId = `set-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    focusSetId.current = newSetId;
    const updated = (formData.days || []).map((d) =>
      d.id === dayId
        ? {
            ...d,
            sets: [
              {
                id: newSetId,
                artist: '',
                stageId: formData.stages?.[0]?.id || '',
                startTime: '',
                endTime: '',
                artists: [],
              },
              ...(d.sets || []),
            ],
          }
        : d,
    );
    setFormData({ ...formData, days: updated });
  };

  const handleRemoveSet = (dayId: string, setId: string) => {
    const updated = (formData.days || []).map((d) =>
      d.id === dayId ? { ...d, sets: (d.sets || []).filter((s) => s.id !== setId) } : d,
    );
    setFormData({ ...formData, days: updated });
  };

  const handleSetField = (dayId: string, setId: string, field: string, value: string | null) => {
    const updated = (formData.days || []).map((d) =>
      d.id === dayId
        ? {
            ...d,
            sets: (d.sets || []).map((s) => (s.id === setId ? { ...s, [field]: value } : s)),
          }
        : d,
    );
    setFormData({ ...formData, days: updated });
  };

  // Rejoin every B2B set, or the server reads an untouched "Kai b2b Mira" under the new separator as one artist.
  const handleSeparator = (b2bSeparator: string) => {
    const days = formData.days?.map((d) => ({
      ...d,
      sets: (d.sets || []).map((s) =>
        s.artists?.length ? { ...s, artist: joinArtistNames(s.artists.map((a) => a.name), b2bSeparator) } : s,
      ),
    }));
    setFormData({ ...formData, b2bSeparator, ...(days && { days }) });
  };

  const handleSetArtists = (dayId: string, setId: string, artists: Artist[]) => {
    const artist = joinArtistNames(
      artists.map((a) => a.name),
      formData.b2bSeparator,
    );
    const updated = (formData.days || []).map((d) =>
      d.id === dayId
        ? { ...d, sets: (d.sets || []).map((s) => (s.id === setId ? { ...s, artists, artist } : s)) }
        : d,
    );
    setFormData({ ...formData, days: updated });
  };

  // ── Selection and bulk shift ──────────────────────────────────
  const toggleSelect = (setId: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(setId)) next.delete(setId);
      else next.add(setId);
      return next;
    });

  const selectAll = (ids: string[], on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  const handleShift = () => {
    const minutes = Number(shiftMinutes);
    const ids = [...selected];
    const totals = { shifted: 0, skipped: 0, crossedDayStart: 0 };
    try {
      const days = (formData.days || []).map((d) => {
        const r = shiftSetTimes(d.sets || [], ids, minutes);
        totals.shifted += r.shifted;
        totals.skipped += r.skipped;
        totals.crossedDayStart += r.crossedDayStart;
        return { ...d, sets: r.sets };
      });
      setFormData({ ...formData, days });
    } catch {
      // shiftSetTimes throws only its RangeError for a bad minute count.
      toast('Shift must be a whole number of minutes between -720 and 720.', 'error');
      return;
    }
    toast(describeShiftResult(totals, minutes), 'info');
    setSelected(new Set());
  };

  const filtering = query.trim() !== '';
  const total = changes.total;
  const nameIssues = byKey.get('festival:name') ?? [];

  const b2bField = (
    <label className="flex flex-col gap-1 text-sm font-medium text-text-primary md:col-span-2">
      B2B separator
      <input
        type="text"
        maxLength={10}
        placeholder="b2b"
        aria-label="B2B separator"
        value={formData.b2bSeparator || ''}
        onChange={(e) => handleSeparator(e.target.value)}
        className="px-4 py-2 min-h-11 rounded-xl bg-bg-primary border border-border-input text-sm text-text-primary placeholder-text-muted focus:outline-none focus:ring-2 focus:ring-accent-aqua"
      />
      <span>Joins B2B artist names, for example b2b, vs or &amp;.</span>
    </label>
  );

  return (
    <div ref={rootRef} className="bg-bg-card/60 backdrop-blur-xl border border-glass-border rounded-xl p-6 space-y-6">
      <fieldset
        disabled={readOnly}
        className="m-0 min-w-0 space-y-6 border-0 p-0 [&_:is(input,select,textarea,button):disabled]:cursor-not-allowed [&_:is(input,select,textarea,button):disabled]:opacity-60"
      >
      <legend className="sr-only">Festival details</legend>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div data-issue-key="festival:name" data-issue={nameIssues.length ? 'true' : undefined}>
          <label htmlFor="festival-name" className="block text-sm font-medium text-text-primary mb-2">
            Festival name
          </label>
          <input
            id="festival-name"
            type="text"
            placeholder="Festival name"
            value={formData.name || ''}
            onChange={(e) => setFormData({ ...formData, name: e.target.value })}
            disabled={identityLocked}
            aria-describedby={identityLocked ? 'festival-identity-locked' : undefined}
            aria-invalid={nameIssues.length ? true : undefined}
            className={`w-full px-4 py-2 min-h-11 rounded-xl bg-bg-primary border border-border-input text-text-primary placeholder-text-muted focus:outline-none focus:ring-2 focus:ring-accent-aqua ${nameIssues.length ? ERROR_RING : ''}`}
          />
          {nameIssues.map((m, i) => (
            <p key={i} className="mt-1 text-xs text-text-danger">
              {m}
            </p>
          ))}
        </div>
        <div>
          <label htmlFor="festival-location" className="block text-sm font-medium text-text-primary mb-2">
            Location
          </label>
          <input
            id="festival-location"
            type="text"
            placeholder="Location"
            value={formData.location || ''}
            onChange={(e) => setFormData({ ...formData, location: e.target.value })}
            disabled={identityLocked}
            aria-describedby={identityLocked ? 'festival-identity-locked' : undefined}
            className="w-full px-4 py-2 min-h-11 rounded-xl bg-bg-primary border border-border-input text-text-primary placeholder-text-muted focus:outline-none focus:ring-2 focus:ring-accent-aqua"
          />
          {venueGuessed && (
            <p role="status" className="mt-1 text-xs text-accent-amber">
              {organizer ? 'We placed the venue from its address. Drag the pin if it is wrong.' : 'Venue location was guessed from the address. Check the map pin.'}
            </p>
          )}
        </div>
        {identityLocked && (
          <p id="festival-identity-locked" className="text-xs text-text-muted md:col-span-2">
            Ask Festie to change the name or location of a live festival.{' '}
            <a href="mailto:support@festie.us" className="text-accent-aqua underline">
              Contact Festie
            </a>
          </p>
        )}
        <label className="flex flex-col gap-1 text-sm font-medium text-text-primary md:col-span-2">
          Time zone
          <select
            aria-label="Festival time zone"
            value={formData.timeZone || ''}
            onChange={(e) => setFormData({ ...formData, timeZone: e.target.value || null })}
            className="px-4 py-2 min-h-11 rounded-xl bg-bg-primary border border-border-input text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-accent-aqua"
          >
            <option value="" disabled>
              Choose a time zone…
            </option>
            {/* listTimeZones merges in the festival's current value so a custom zone isn't lost. */}
            {organizer ? (
              <>
                <optgroup label="Main US time zones">
                  {timeZoneChoices(formData.timeZone).main.map((zone) => (
                    <option key={zone.value} value={zone.value}>
                      {zone.label}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Other">
                  {timeZoneChoices(formData.timeZone).other.map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                </optgroup>
              </>
            ) : (
              listTimeZones(formData.timeZone).map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))
            )}
          </select>
          <span>Set times, countdowns and reminders use this zone.</span>
        </label>
        {organizer ? (
          <details className="md:col-span-2">
            <summary className="min-h-11 cursor-pointer text-sm text-text-secondary">Advanced</summary>
            {b2bField}
          </details>
        ) : (
          b2bField
        )}
        {!organizer && (
        <div className="flex flex-col gap-1 text-sm font-medium text-text-primary md:col-span-2">
          <label htmlFor="festival-series" className="flex flex-col gap-1">
            Series
            <select
              id="festival-series"
              value={newSeries ? NEW_SERIES : formData.seriesId || ''}
              onChange={(e) => handleSeriesSelect(e.target.value)}
              className="px-4 py-2 min-h-11 rounded-xl bg-bg-primary border border-border-input text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-accent-aqua"
            >
              <option value="">No series</option>
              {seriesOptions.map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
              <option value={NEW_SERIES}>New series…</option>
            </select>
          </label>
          {newSeries && (
            <input
              type="text"
              maxLength={60}
              aria-label="New series id"
              value={formData.seriesId || ''}
              onChange={(e) => setFormData({ ...formData, seriesId: slugifySeriesInput(e.target.value) || null })}
              className="px-4 py-2 min-h-11 rounded-xl bg-bg-primary border border-border-input text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-accent-aqua"
            />
          )}
          {siblings.length > 0 && <span>Also in this series: {siblings.map((s) => s.name).join(', ')}</span>}
          {mistypedSeries && (
            <span role="status" className="text-accent-amber">
              No other festival uses this id. Check the spelling.
            </span>
          )}
          <span>Links editions so followers of an earlier edition hear about this one. Use lower-case letters, digits and hyphens.</span>
        </div>
        )}
      </div>

      {/* Stages */}
      <div className="border-t border-glass-border pt-4">
        <h2 className="type-label text-text-primary mb-3">Stages</h2>
        {(formData.stages || []).length === 0 && (
          <p className="mb-3 text-sm text-text-muted">No stages yet. Add one before you add artists.</p>
        )}
        <div className="space-y-2">
          {(formData.stages || []).map((stage, i) => {
            const stageIssues = byKey.get(`stage:${stage.id}`) ?? byKey.get(`stage#${i}`) ?? [];
            return (
              <div
                key={stage.id}
                data-issue-key={`stage:${stage.id}`}
                data-issue={stageIssues.length ? 'true' : undefined}
              >
                <div className="flex gap-2 items-end">
                  <input
                    type="text"
                    placeholder="Stage name"
                    aria-label="Stage name"
                    aria-invalid={stageIssues.length ? true : undefined}
                    value={stage.name}
                    onChange={(e) => handleStageName(i, e.target.value)}
                    className={`flex-1 min-w-0 px-3 py-2 min-h-11 rounded-xl bg-bg-primary border border-border-input text-sm text-text-primary placeholder-text-muted focus:outline-none focus:ring-2 focus:ring-accent-aqua ${stageIssues.length ? ERROR_RING : ''}`}
                  />
                  <input
                    type="color"
                    aria-label={`Stage color for ${stage.name || 'new stage'}`}
                    value={stage.color}
                    onChange={(e) => handleStageColor(i, e.target.value)}
                    className="w-12 min-w-11 h-11 shrink-0 rounded-xl cursor-pointer"
                  />
                  <button
                    onClick={() => handleRemoveStage(stage.id)}
                    aria-label={`Remove stage ${stage.name || 'new stage'}`}
                    className="px-2 py-2 min-h-11 shrink-0 rounded-xl bg-accent-coral/20 text-text-danger hover:bg-accent-coral/30 transition-colors text-sm"
                  >
                    Remove
                  </button>
                </div>
                {stageIssues.map((m, k) => (
                  <p key={k} className="mt-1 text-xs text-text-danger">
                    {m}
                  </p>
                ))}
              </div>
            );
          })}
        </div>
        <button
          onClick={handleAddStage}
          className="mt-3 px-3 py-1.5 min-h-11 rounded-xl bg-accent-aqua/20 text-accent-aqua hover:bg-accent-aqua/30 transition-colors text-sm font-medium"
        >
          <span className="inline-flex items-center gap-1.5">
            <Plus className="w-4 h-4" aria-hidden="true" />
            Add stage
          </span>
        </button>
      </div>

      {formData.lineup !== undefined && (
        <AnnouncedNames
          lineup={formData.lineup}
          days={formData.days || []}
          savedDays={savedDays}
          savedLineup={savedLineup}
          stages={formData.stages}
          separator={formData.b2bSeparator}
          savedAt={formData.updatedAt}
          interestCounts={interestCounts}
          onChange={(lineup, days) => setFormData({ ...formData, lineup, ...(days ? { days } : {}) })}
        />
      )}

      {/* Days */}
      <div className="border-t border-glass-border pt-4">
        <h2 className="type-label text-text-primary mb-3">Days and artists</h2>
        {engagementError && <p className="text-xs text-text-muted mb-3">Couldn't load pick counts.</p>}
        <input
          type="search"
          placeholder="Filter by artist or stage"
          aria-label="Filter by artist or stage"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="mb-3 w-full px-3 py-2 min-h-11 rounded-xl bg-bg-primary border border-border-input text-sm text-text-primary placeholder-text-muted focus:outline-none focus:ring-2 focus:ring-accent-aqua"
        />
        {selected.size > 0 && (
          <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl bg-bg-primary/60 border border-glass-border p-2 text-sm text-text-primary">
            <span>{selected.size} selected</span>
            <input
              type="number"
              aria-label="Minutes to shift"
              step={5}
              min={-720}
              max={720}
              value={shiftMinutes}
              onChange={(e) => setShiftMinutes(e.target.value)}
              className="w-24 px-2 py-1 min-h-11 rounded bg-bg-primary border border-border-input text-sm"
            />
            <button
              type="button"
              onClick={handleShift}
              className="px-3 py-1.5 min-h-11 min-w-11 rounded-xl bg-accent-aqua/20 text-accent-aqua hover:bg-accent-aqua/30 transition-colors text-sm font-medium"
            >
              Shift times
            </button>
            <button
              type="button"
              onClick={() => setSelected(new Set())}
              className="px-3 py-1.5 min-h-11 min-w-11 rounded-xl bg-bg-primary border border-glass-border text-sm"
            >
              Clear
            </button>
          </div>
        )}
        {(formData.days || []).length === 0 && (
          <p className="mb-3 text-sm text-text-muted">No days yet. Add one to start the schedule.</p>
        )}
        <div className="space-y-3">
          {(formData.days || []).map((day, dayIndex) => {
            const visibleSets = filterLineup(day.sets || [], formData.stages || [], query);
            // A viewer's expand button sits in the disabled fieldset, so every day opens for reading.
            const expanded =
              readOnly || expandedDays.has(day.id) || dayHasIssue(day, dayIndex) || (filtering && visibleSets.length > 0);
            return (
              <div
                key={day.id}
                data-issue-key={`day:${dayIndex}`}
                data-issue={byKey.has(`day:${dayIndex}`) ? 'true' : undefined}
              >
                <DayEditor
                  day={day}
                  stages={formData.stages || []}
                  separator={formData.b2bSeparator}
                  engagement={engagement}
                  issues={byKey.get(`day:${dayIndex}`) ?? []}
                  issueMap={byKey}
                  issueFields={fieldsBySet}
                  changedSetIds={changes.changedSetIds}
                  newSetIds={changes.newSetIds}
                  selected={selected}
                  onToggleSelect={toggleSelect}
                  onSelectAll={selectAll}
                  visibleSets={visibleSets}
                  filterQuery={query}
                  organizer={organizer}
                  isExpanded={expanded}
                  onToggleExpand={() => toggleDayExpanded(day.id)}
                  onLabelChange={(v) => handleDayLabel(day.id, v)}
                  onDateChange={(v) => handleDayDate(day.id, v)}
                  onRemoveDay={() => handleRemoveDay(day.id)}
                  onAddSet={() => handleAddSet(day.id)}
                  onRemoveSet={(setId) => handleRemoveSet(day.id, setId)}
                  onSetField={(setId, field, value) => handleSetField(day.id, setId, field, value)}
                  onSetArtists={(setId, artists) => handleSetArtists(day.id, setId, artists)}
                />
              </div>
            );
          })}
        </div>
        <button
          onClick={handleAddDay}
          className="mt-3 px-3 py-1.5 min-h-11 rounded-xl bg-accent-aqua/20 text-accent-aqua hover:bg-accent-aqua/30 transition-colors text-sm font-medium"
        >
          <span className="inline-flex items-center gap-1.5">
            <Plus className="w-4 h-4" aria-hidden="true" />
            Add day
          </span>
        </button>
      </div>

      {editingId && !organizer && (
        <div className="border-t border-glass-border pt-4">
          <SetTimeReleasePanel festivalId={editingId} refreshKey={formData.updatedAt} />
        </div>
      )}

      {issues.length > 0 && (
        <div role="alert" className="rounded-xl border border-accent-coral p-3 space-y-1">
          <p className="text-sm font-medium text-text-danger">Fix these before saving</p>
          {issues.map((issue, i) => (
            <button
              key={i}
              type="button"
              onClick={() => jumpToIssue(issue)}
              className="block min-h-11 text-left text-sm text-text-primary hover:underline"
            >
              {issue.message}
            </button>
          ))}
        </div>
      )}

      {editingId && organizer && !alertsOn && !readOnly && (
        <p className="border-t border-glass-border pt-4 text-sm text-text-secondary">
          Attendees are alerted after Festie checks the change.
        </p>
      )}

      {editingId && (!organizer || (alertsOn && !readOnly)) && (
        <div className="border-t border-glass-border pt-4">
          <Checkbox
            label={<span className="font-medium">Tell people whose picks changed</span>}
            aria-describedby="festival-notify-pickers-help"
            checked={notifyPickers}
            onChange={(e) => onNotifyPickersChange(e.target.checked)}
          />
          <p id="festival-notify-pickers-help" className="pl-8 text-xs text-text-muted">
            Sends one alert to each person who picked a set you moved, removed or gave its first time on a day whose set-time alert already went out, and, when cancel alerts are on, to each person who marked an act you cancelled.
          </p>
        </div>
      )}

      </fieldset>

      <div ref={actionBarRef} className="sticky bottom-0 z-10 flex flex-wrap items-center justify-end gap-2 border-t border-glass-border bg-bg-primary px-2 pb-2 pt-4">
        {editingId && (
          <span className="w-full text-sm text-text-muted sm:mr-auto sm:w-auto">
            {total > 0 ? `${plural(total, 'unsaved change')}` : 'All changes saved'}
          </span>
        )}
        <button
          onClick={onCancel}
          className="px-4 py-2 min-h-11 rounded-xl bg-bg-primary border border-glass-border text-text-primary hover:bg-bg-primary/80 transition-colors text-sm font-medium"
        >
          {readOnly ? 'Close' : 'Cancel'}
        </button>
        {!readOnly && editingId && total > 0 && (
          <button
            onClick={onDiscard}
            className="px-4 py-2 min-h-11 rounded-xl bg-bg-primary border border-glass-border text-text-primary hover:bg-bg-primary/80 transition-colors text-sm font-medium"
          >
            Discard
          </button>
        )}
        {!readOnly && (
        <button
          onClick={onSave}
          disabled={saving || (!!editingId && total === 0)}
          className="px-4 py-2 min-h-11 rounded-xl bg-accent-aqua text-[var(--text-on-light-accent)] hover:opacity-80 transition-opacity text-sm font-medium whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {saving ? 'Saving…' : editingId ? (total > 0 ? `Save ${plural(total, 'change')}` : 'Save') : 'Create festival'}
        </button>
        )}
      </div>
      <ConfirmDialog
        open={pendingRemove !== null}
        onOpenChange={(o) => !o && setPendingRemove(null)}
        title={pendingRemove?.title ?? ''}
        description={pendingRemove?.description}
        confirmLabel="Remove"
        destructive
        onConfirm={() => {
          pendingRemove?.run();
          setPendingRemove(null);
        }}
      />
    </div>
  );
}
