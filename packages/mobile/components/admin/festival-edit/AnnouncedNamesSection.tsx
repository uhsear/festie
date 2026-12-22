import { useEffect, useMemo, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { matchArtists, mapErrorToUserMessage } from '@festie/shared/services';
import type { LineupInterestCounts } from '@festie/shared/services';
import { MAX_ARTISTS_PER_SET } from '@festie/shared/constants';
import { ANNOUNCED_NAMES_COPY as COPY } from '@festie/shared/constants/announcedNamesCopy';
import {
  MAX_LINEUP_LINES,
  coverLineup,
  describeMerge,
  describeParse,
  findNearMatches,
  lineupEntryKey,
  lineupNotices,
  lineupToText,
  matchCandidateSets,
  mergeLineupPaste,
  parseLineupJson,
  parseLineupText,
} from '@festie/shared/utils';
import type { LineupDraft } from '@festie/shared/utils';
import type { LineupEntry } from '@festie/shared/types';
import AppPressable from '../../AppPressable';
import DialogShell from '../../DialogShell';
import TextField from '../../TextField';
import ConfirmDialog from '../ConfirmDialog';
import { buildRowActions, copyActToDay, removeSetsById, type DayRow, type RowActionKey, type StageRow } from '../../../app/admin/festivalEditState';
import { makeStyles, typeStyle } from '../../../hooks/useTokens';
import AnnouncedNameRowActions from './AnnouncedNameRowActions';

interface Props {
  lineup: LineupDraft[];
  days: DayRow[];
  /** Days as last saved, so the notices can name acts that a removed set unschedules. */
  savedDays?: DayRow[];
  /** The lineup as last saved, so the notices can count marks on entries this save removes. */
  savedLineup?: LineupDraft[];
  stages: StageRow[];
  separator: string;
  /** Changes whenever a save lands, which clears "Not saved yet". */
  savedAt?: string | null;
  /** Marks per entry id (admin demand view). Absent for an organizer. */
  interestCounts?: LineupInterestCounts;
  /** Artist matching runs in admin scope only (web useCanMatchArtists). */
  canMatch: boolean;
  /** A viewer sees the names but cannot change them. */
  readOnly: boolean;
  /** `nextDays` comes with a change that also edits sets: Cancelled removes the act's sets, Copy to day adds one. */
  onChange: (next: LineupDraft[], nextDays?: DayRow[]) => void;
}

type Filter = keyof typeof COPY.filters;
const FILTERS: Filter[] = ['all', 'tba', 'unscheduled', 'cancelled'];
/** The match route takes at most this many names per call. */
const MATCH_BATCH = 500;
const TIERS = [1, 2, 3, 4, 5, 6, 7, 8, 9];

const nameKey = (name: string) => name.trim().toLowerCase();
const joinNames = (e: LineupDraft, sep: string) => e.artists.map((a) => a.name).join(` ${sep} `);
/** An id-less entry is new, so its row key falls back to the position. */
const rowKey = (e: LineupDraft, i: number) => e.id ?? `new-${i}`;
const newSetId = () => `set-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const dayName = (d: DayRow, i: number) => d.label || d.date || COPY.copy.dayFallback(i + 1);

interface Choice {
  title: string;
  message?: string;
  options: { value: string; label: string; selected?: boolean }[];
  onPick: (value: string) => void;
}
interface Confirm {
  title: string;
  message: string;
  confirmLabel: string;
  run: () => void;
}
type TextEdit = { kind: 'rename' | 'posterName'; index: number; value: string; error: string | null };

function ActionButton({ label, onPress, danger = false, secondary = false, disabled = false }: { label: string; onPress: () => void; danger?: boolean; secondary?: boolean; disabled?: boolean }) {
  const styles = useStyles();
  return (
    <AppPressable
      style={[styles.button, secondary ? styles.buttonSecondary : danger ? styles.buttonDanger : styles.buttonPrimary, disabled && styles.disabled]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
    >
      <Text style={secondary ? styles.buttonSecondaryText : danger ? styles.buttonDangerText : styles.buttonPrimaryText}>{label}</Text>
    </AppPressable>
  );
}

export default function AnnouncedNamesSection({
  lineup,
  days,
  savedDays,
  savedLineup,
  stages,
  separator,
  savedAt,
  interestCounts,
  canMatch,
  readOnly,
  onChange,
}: Props) {
  const styles = useStyles();
  const sep = separator || 'b2b';
  const editable = !readOnly;
  const [filter, setFilter] = useState<Filter>('all');
  const [unsaved, setUnsaved] = useState(false);
  const [dialog, setDialog] = useState<null | 'paste' | 'edit'>(null);
  const [text, setText] = useState('');
  const [jsonMode, setJsonMode] = useState(false);
  const [mode, setMode] = useState<'add' | 'replace'>('add');
  const [dayDate, setDayDate] = useState('');
  const [sameAs, setSameAs] = useState<Record<number, string>>({});
  const [confirmRemoval, setConfirmRemoval] = useState(false);
  const [cancelNotes, setCancelNotes] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [textEdit, setTextEdit] = useState<TextEdit | null>(null);
  const [matchFor, setMatchFor] = useState<number | null>(null);
  const [linked, setLinked] = useState<string[]>([]);
  const [matchInfo, setMatchInfo] = useState<{ linked: number; needChoice: number } | null>(null);
  const [matchFailed, setMatchFailed] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a landed save clears the "Not saved yet" marker and the cancel notes.
    setUnsaved(false);
    setCancelNotes({});
  }, [savedAt]);

  const latestLineup = useRef(lineup);
  useEffect(() => {
    latestLineup.current = lineup;
  });
  const matchRun = useRef(0);

  /** Asks the server which unlinked names match an artist (one call per 500 names), then links the clear ones. */
  const matchNames = async (list: LineupDraft[]) => {
    const run = ++matchRun.current;
    const names = [
      ...new Map(list.flatMap((e) => e.artists).filter((a) => !a.id && a.name.trim()).map((a) => [nameKey(a.name), a.name.trim()])).values(),
    ];
    setMatchFailed(false);
    if (names.length === 0 || !canMatch) {
      setMatchInfo(null);
      return;
    }
    try {
      const found = [];
      for (let i = 0; i < names.length; i += MATCH_BATCH) {
        found.push(...(await matchArtists(names.slice(i, i + MATCH_BATCH).map((name) => ({ name })))));
      }
      if (run !== matchRun.current) return;
      const linkTo = new Map<string, { id: string; name: string }>();
      let needChoice = 0;
      found.forEach((f, i) => {
        if (f.outcome === 'linked' && f.candidates[0]) linkTo.set(nameKey(names[i]!), f.candidates[0]);
        else if (f.outcome === 'pick') needChoice++;
      });
      if (linkTo.size > 0) {
        onChange(
          latestLineup.current.map((e) => ({
            ...e,
            artists: e.artists.map((a) => {
              const c = a.id ? undefined : linkTo.get(nameKey(a.name));
              return c ? { ...a, id: c.id, name: c.name } : a;
            }),
          })),
        );
      }
      setMatchInfo(linkTo.size + needChoice > 0 ? { linked: linkTo.size, needChoice } : null);
    } catch (err) {
      // Offline or refused: the names stay free text and the server resolves them on save.
      console.warn('Could not match the announced names', mapErrorToUserMessage(err, ''));
      if (run === matchRun.current) setMatchFailed(true);
    }
  };

  const datedDays = days.filter((d) => d.date);
  // New lines have no id until the server saves them, so the cover rule gets a stand-in key.
  const keyed = useMemo<LineupEntry[]>(
    () => lineup.map((e, i) => ({ ...e, id: rowKey(e, i), announcedAt: e.announcedAt ?? '' })),
    [lineup],
  );
  const cover = useMemo(() => coverLineup(keyed, days, sep), [keyed, days, sep]);
  const notices = useMemo(() => lineupNotices(keyed, days, sep, savedDays), [keyed, days, savedDays, sep]);

  /** Marks on an entry, open and converted together. Converted marks still show demand. */
  const marksOf = (entry: LineupDraft) => {
    const counts = entry.id ? interestCounts?.[entry.id] : undefined;
    return counts ? counts.open + counts.converted : 0;
  };
  const totalMarks = (entries: LineupDraft[]) => entries.reduce((sum, e) => sum + marksOf(e), 0);
  const marksPhrase = (entries: LineupDraft[]) => {
    const total = totalMarks(entries);
    if (total === 0) return '';
    return entries.length === 1 ? COPY.marksOne(total) : COPY.marksMany(total);
  };

  // Saved entries that this form no longer holds, and the marks they carry.
  const presentIds = new Set(lineup.map((e) => e.id));
  const removedMarked = (savedLineup ?? []).filter((e) => e.id && !presentIds.has(e.id) && marksOf(e) > 0);
  const saveNotices = removedMarked.length
    ? [...notices, COPY.removedMarks(removedMarked.length, totalMarks(removedMarked))]
    : notices;

  const parsed = useMemo(
    () => (!text.trim() ? null : jsonMode ? parseLineupJson(text, sep) : parseLineupText(text, sep)),
    [text, jsonMode, sep],
  );
  const merge = useMemo(
    () =>
      parsed
        ? mergeLineupPaste(lineup, parsed.entries, {
            mode,
            dayDate: dayDate || null,
            sameAs,
            exactTiers: parsed.hasHeadings || dialog === 'edit',
            exactNames: dialog === 'edit',
          })
        : null,
    [parsed, lineup, mode, dayDate, sameAs, dialog],
  );
  const nearMatches = useMemo(() => (parsed ? findNearMatches(lineup, parsed.entries) : []), [parsed, lineup]);
  const blocking = parsed?.flags.filter((f) => f.blocking) ?? [];
  const tooMany = (merge?.lineup.length ?? 0) > MAX_LINEUP_LINES;
  const canApply = editable && !!parsed && !parsed.error && parsed.entries.length > 0 && blocking.length === 0 && !tooMany;

  const openDialog = (kind: 'paste' | 'edit') => {
    setDialog(kind);
    setText(kind === 'edit' ? lineupToText(lineup, sep) : '');
    setJsonMode(false);
    setMode(kind === 'edit' ? 'replace' : 'add');
    setDayDate('');
    setSameAs({});
    setConfirmRemoval(false);
  };

  // Entries a replace would drop, so the confirm can say how many people marked them.
  const keptIds = new Set(merge?.lineup.map((e) => e.id));
  const droppedByMerge = merge ? lineup.filter((e) => e.id && !keptIds.has(e.id)) : [];

  const apply = () => {
    if (!merge) return;
    if (mode === 'replace' && merge.summary.removed > 0 && !confirmRemoval) {
      setConfirmRemoval(true);
      return;
    }
    onChange(merge.lineup);
    setUnsaved(true);
    setDialog(null);
    void matchNames(merge.lineup);
  };

  const patch = (index: number, change: Partial<LineupDraft>) => {
    onChange(lineup.map((e, i) => (i === index ? { ...e, ...change } : e)));
    setUnsaved(true);
  };

  const removeRows = (indices: number[]) => {
    const drop = new Set(indices);
    onChange(lineup.filter((_, i) => !drop.has(i)));
    setUnsaved(true);
  };

  /** Every removal asks first. An entry with marks says so: a removed act takes its marks with it. */
  const requestRemoval = (indices: number[]) => {
    const marked = indices.filter((i) => marksOf(lineup[i]!) > 0).length;
    const picked = indices.map((i) => lineup[i]!);
    const message =
      marked === 0
        ? indices.length === 1
          ? COPY.confirmRemove.plain
          : COPY.confirmRemove.plainMany(indices.length)
        : indices.length === 1
          ? COPY.confirmRemove.marked(marksPhrase(picked))
          : COPY.confirmRemove.markedMany(marked, indices.length, marksPhrase(picked));
    setConfirm({
      title: indices.length > 1 ? COPY.confirmRemove.many : COPY.confirmRemove.one,
      message,
      confirmLabel: COPY.confirmRemove.confirm,
      run: () => removeRows(indices),
    });
  };

  /** Cancelling an act takes its covering sets off the grid in the same edit, so no struck-through act sits on the timetable. */
  const applyCancelled = (index: number, on: boolean) => {
    const entry = lineup[index]!;
    const key = rowKey(entry, index);
    const status = on ? ('cancelled' as const) : ('announced' as const);
    const next = lineup.map((e, i) => (i === index ? { ...e, status } : e));
    const setIds = new Set(on ? (cover[key]?.setIds ?? []) : []);
    setUnsaved(true);
    setCancelNotes((prev) => {
      const rest = { ...prev };
      delete rest[key];
      return setIds.size === 0 ? rest : { ...rest, [key]: COPY.cancelNote(setIds.size) };
    });
    if (setIds.size === 0) return onChange(next);
    onChange(next, removeSetsById(days, setIds));
  };

  const requestCancelled = (index: number, on: boolean) => {
    const sets = on ? (cover[rowKey(lineup[index]!, index)]?.setIds.length ?? 0) : 0;
    if (sets === 0) return applyCancelled(index, on);
    setConfirm({
      title: COPY.actions.cancel,
      message: COPY.cancelNote(sets),
      confirmLabel: COPY.actions.cancel,
      run: () => applyCancelled(index, on),
    });
  };

  /** Adds a set with the act's artists and poster name and no times to the chosen day. The next Save writes it. */
  const copyToDay = (index: number, dayIndex: number, stageId: string) => {
    onChange(lineup, copyActToDay(days, dayIndex, lineup[index]!, stageId, sep, newSetId()));
    setUnsaved(true);
  };

  const openCopy = (index: number) => {
    if (days.length === 0 || stages.length === 0) {
      setChoice({ title: COPY.copy.title, message: days.length === 0 ? COPY.copy.needDay : COPY.copy.needStage, options: [], onPick: () => {} });
      return;
    }
    setChoice({
      title: COPY.copy.dayLabel,
      message: COPY.copy.description,
      options: days.map((d, i) => ({ value: String(i), label: dayName(d, i) })),
      onPick: (dayValue) => {
        if (stages.length === 1) return copyToDay(index, Number(dayValue), stages[0]!.id);
        // The next dialog opens after this one closes, so two modals never stack.
        setTimeout(
          () =>
            setChoice({
              title: COPY.copy.stageLabel,
              message: COPY.copy.description,
              options: stages.map((st) => ({ value: st.id, label: st.name })),
              onPick: (stageId) => copyToDay(index, Number(dayValue), stageId),
            }),
          0,
        );
      },
    });
  };

  const openMatch = (index: number) => {
    setMatchFor(index);
    setLinked(lineup[index]!.linkedSetIds ?? []);
  };
  const matchCandidates = matchFor === null ? [] : matchCandidateSets(lineup[matchFor]!, days, sep);

  /** Links stay a hand-made list: ids the dialog could not show (a deleted set) are kept as they were. */
  const saveLinks = () => {
    if (matchFor === null) return;
    const offered = new Set(matchCandidates.map((c) => c.setId));
    const kept = (lineup[matchFor]!.linkedSetIds ?? []).filter((id) => !offered.has(id));
    patch(matchFor, { linkedSetIds: [...kept, ...linked.filter((id) => offered.has(id))].slice(0, 10) });
    setMatchFor(null);
  };

  const setWhen = (setId: string, dayIndex: number) => {
    const set = days[dayIndex]?.sets.find((s) => s.id === setId);
    const stage = stages.find((st) => st.id === set?.stageId)?.name;
    return [dayName(days[dayIndex]!, dayIndex), stage, set?.startTime || COPY.match.timeTba].filter(Boolean).join(' · ');
  };

  const rename = (index: number, value: string): string | null => {
    const entry = lineup[index]!;
    const names = value
      .split(new RegExp(`\\s+(?:${sep.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}|b2b)\\s+`, 'i'))
      .map((n) => n.trim())
      .filter(Boolean);
    if (names.length === 0) return COPY.renameEmpty;
    if (names.length > MAX_ARTISTS_PER_SET) return COPY.renameTooMany(MAX_ARTISTS_PER_SET);
    // A name that survives the rename keeps its links.
    const links = new Map(entry.artists.map((a) => [a.name.toLowerCase(), a.links ?? {}]));
    patch(index, { artists: names.map((name) => ({ name, links: links.get(name.toLowerCase()) ?? {} })) });
    return null;
  };

  const commitText = () => {
    if (!textEdit) return;
    if (textEdit.kind === 'rename') {
      const refused = rename(textEdit.index, textEdit.value);
      if (refused) return setTextEdit({ ...textEdit, error: refused });
    } else {
      patch(textEdit.index, { displayName: textEdit.value.trim() || null });
    }
    setTextEdit(null);
  };

  const onRowAction = (index: number, key: RowActionKey) => {
    const entry = lineup[index]!;
    switch (key) {
      case 'rename':
        return setTextEdit({ kind: 'rename', index, value: joinNames(entry, sep), error: null });
      case 'posterName':
        return setTextEdit({ kind: 'posterName', index, value: entry.displayName ?? '', error: null });
      case 'tier':
        return setChoice({
          title: COPY.actions.tier,
          options: [{ value: '', label: COPY.noTier, selected: !entry.tier }, ...TIERS.map((n) => ({ value: String(n), label: COPY.tier(n), selected: entry.tier === n }))],
          onPick: (v) => patch(index, { tier: v ? Number(v) : null }),
        });
      case 'day': {
        const gone = !!entry.dayDate && !datedDays.some((d) => d.date === entry.dayDate);
        return setChoice({
          title: COPY.actions.day,
          options: [
            { value: '', label: COPY.dayTba, selected: !entry.dayDate },
            ...(gone ? [{ value: entry.dayDate!, label: COPY.dayRemoved(entry.dayDate!), selected: true }] : []),
            ...datedDays.map((d) => ({ value: d.date, label: d.label || d.date, selected: entry.dayDate === d.date })),
          ],
          onPick: (v) => patch(index, { dayDate: v || null }),
        });
      }
      case 'cancel':
        return requestCancelled(index, true);
      case 'restore':
        return requestCancelled(index, false);
      case 'copyToDay':
        return openCopy(index);
      case 'matchesSet':
        return openMatch(index);
      case 'remove':
        return requestRemoval([index]);
    }
  };

  const rows = lineup
    .map((entry, index) => ({ entry, index }))
    .filter(({ entry, index }) => {
      if (filter === 'tba') return !entry.dayDate;
      if (filter === 'cancelled') return entry.status === 'cancelled';
      if (filter === 'unscheduled') return entry.status !== 'cancelled' && cover[rowKey(entry, index)]?.state !== 'scheduled';
      return true;
    });

  const duplicates = useMemo(() => {
    const seen = new Set<string>();
    const dup = new Set<number>();
    lineup.forEach((e, i) => {
      const key = lineupEntryKey(e);
      if (seen.has(key)) dup.add(i);
      seen.add(key);
    });
    return dup;
  }, [lineup]);

  const stateChip = (entry: LineupDraft, index: number) => {
    if (entry.status === 'cancelled') return COPY.chip.cancelled;
    const n = cover[rowKey(entry, index)]?.setIds.length ?? 0;
    return n > 0 ? COPY.chip.scheduled(n) : COPY.chip.announced;
  };

  const chips = (options: { value: string; label: string }[], current: string, onPick: (v: string) => void, label: string) => (
    <View style={styles.chipRow}>
      {options.map((o) => (
        <AppPressable
          key={o.value}
          style={[styles.chip, current === o.value && styles.chipOn]}
          onPress={() => onPick(o.value)}
          disabled={!editable}
          accessibilityRole="radio"
          accessibilityLabel={`${label}: ${o.label}`}
          accessibilityState={{ selected: current === o.value, disabled: !editable }}
        >
          <Text style={[styles.chipText, current === o.value && styles.chipTextOn]}>{o.label}</Text>
        </AppPressable>
      ))}
    </View>
  );

  return (
    <View style={styles.section}>
      <View style={styles.headRow}>
        <Text style={styles.heading} accessibilityRole="header">
          {COPY.heading}
        </Text>
        <Text style={styles.muted}>{COPY.count(lineup.length)}</Text>
      </View>
      {unsaved ? (
        <Text style={styles.amber} accessibilityRole="alert">
          {COPY.unsaved}
        </Text>
      ) : null}
      <Text style={styles.muted}>{COPY.intro}</Text>
      {readOnly ? <Text style={styles.muted}>{COPY.readOnly}</Text> : null}
      {lineup.length > 0 ? COPY.tips.map((tip) => (
        <Text key={tip} style={styles.muted}>
          {tip}
        </Text>
      )) : null}
      {editable ? (
        <View style={styles.buttonRow}>
          <ActionButton label={COPY.pasteNames} onPress={() => openDialog('paste')} />
          {lineup.length > 0 ? <ActionButton label={COPY.editNames} onPress={() => openDialog('edit')} /> : null}
          {lineup.length > 0 ? <ActionButton label={COPY.removeAll} onPress={() => requestRemoval(lineup.map((_, i) => i))} danger /> : null}
        </View>
      ) : null}

      {saveNotices.length > 0 ? (
        <View style={styles.notice}>
          {saveNotices.map((n) => (
            <Text key={n} style={styles.amber}>
              {n}
            </Text>
          ))}
        </View>
      ) : null}

      {matchInfo ? (
        <View style={styles.notice}>
          {matchInfo.linked > 0 ? <Text style={styles.body}>{COPY.artists.linked(matchInfo.linked)}</Text> : null}
          {matchInfo.needChoice > 0 ? <Text style={styles.body}>{COPY.artists.needChoice(matchInfo.needChoice)}</Text> : null}
        </View>
      ) : null}
      {matchFailed ? (
        <View style={styles.notice}>
          <Text style={styles.body}>{COPY.artists.failed}</Text>
          <ActionButton label={COPY.artists.retry} onPress={() => void matchNames(latestLineup.current)} secondary />
        </View>
      ) : null}

      {lineup.length > 0 ? (
        <>
          <View style={styles.chipRow}>
            {FILTERS.map((f) => (
              <AppPressable
                key={f}
                style={[styles.chip, filter === f && styles.chipOn]}
                onPress={() => setFilter(f)}
                accessibilityRole="button"
                accessibilityLabel={`${COPY.filterLabel}: ${COPY.filters[f]}`}
                accessibilityState={{ selected: filter === f }}
              >
                <Text style={[styles.chipText, filter === f && styles.chipTextOn]}>{COPY.filters[f]}</Text>
              </AppPressable>
            ))}
          </View>
          {rows.map(({ entry, index }) => {
            const key = rowKey(entry, index);
            const label = joinNames(entry, sep);
            const canCopy = cover[key]?.state === 'announced';
            const marks = marksOf(entry);
            const detail = [
              entry.displayName ? entry.displayName : null,
              entry.tier ? COPY.tier(entry.tier) : null,
              entry.dayDate ?? COPY.dayTba,
              stateChip(entry, index),
              marks > 0 ? COPY.chip.marked(marks) : null,
              (entry.linkedSetIds ?? []).length > 0 ? COPY.chip.linked(entry.linkedSetIds.length) : null,
            ]
              .filter(Boolean)
              .join(' · ');
            return (
              <View key={key} style={styles.row}>
                <View style={styles.rowText}>
                  <Text style={[styles.rowName, entry.status === 'cancelled' && styles.struck]}>{label}</Text>
                  <Text style={styles.muted}>{detail}</Text>
                  {cancelNotes[key] ? (
                    <Text style={styles.amber} accessibilityRole="alert">
                      {cancelNotes[key]}
                    </Text>
                  ) : null}
                  {duplicates.has(index) ? <Text style={styles.danger}>{COPY.duplicate}</Text> : null}
                </View>
                {editable ? (
                  <AnnouncedNameRowActions
                    name={label}
                    actions={buildRowActions({ cancelled: entry.status === 'cancelled', canCopy })}
                    onSelect={(action) => onRowAction(index, action)}
                  />
                ) : null}
              </View>
            );
          })}
          {rows.length === 0 ? <Text style={styles.muted}>{COPY.noMatchFilter}</Text> : null}
        </>
      ) : null}

      <DialogShell visible={dialog !== null} onClose={() => setDialog(null)} cardStyle={styles.card} scroll contentStyle={styles.cardContent}>
        <Text style={styles.title} accessibilityRole="header">
          {dialog === 'edit' ? COPY.paste.editTitle : COPY.paste.pasteTitle}
        </Text>
        <Text style={styles.muted}>{COPY.paste.description}</Text>
        <TextField
          multiline
          value={text}
          editable={editable}
          autoCapitalize="none"
          autoCorrect={false}
          accessibilityLabel={jsonMode ? COPY.paste.jsonLabel : COPY.paste.namesLabel}
          onChangeText={(v) => {
            setText(v);
            setSameAs({});
            setConfirmRemoval(false);
          }}
        />
        {dialog === 'paste' ? (
          <>
            <AppPressable
              style={styles.toggle}
              onPress={() => setJsonMode((v) => !v)}
              disabled={!editable}
              accessibilityRole="switch"
              accessibilityLabel={COPY.paste.json}
              accessibilityState={{ checked: jsonMode, disabled: !editable }}
            >
              <Text style={styles.body}>{`${jsonMode ? '[x]' : '[ ]'} ${COPY.paste.json}`}</Text>
            </AppPressable>
            <Text style={styles.muted}>{COPY.paste.modeLegend}</Text>
            {chips(
              [
                { value: 'add', label: COPY.paste.modeAdd },
                { value: 'replace', label: COPY.paste.modeReplace },
              ],
              mode,
              (v) => setMode(v as 'add' | 'replace'),
              COPY.paste.modeLegend,
            )}
            {chips(
              [{ value: '', label: COPY.paste.noDay }, ...datedDays.map((d) => ({ value: d.date, label: d.label || d.date }))],
              dayDate,
              setDayDate,
              COPY.paste.dayLabel,
            )}
          </>
        ) : null}
        {parsed?.error ? <Text style={styles.danger} accessibilityRole="alert">{parsed.error}</Text> : null}
        {parsed && !parsed.error ? (
          <View style={styles.previewBox}>
            <Text style={styles.body}>{describeParse(parsed)}</Text>
            {parsed.skipped > 0 ? <Text style={styles.muted}>{COPY.paste.skipped(parsed.skipped)}</Text> : null}
            {merge && lineup.length > 0 ? <Text style={styles.body}>{describeMerge(merge.summary, mode)}</Text> : null}
            {parsed.flags.map((f, i) => (
              <Text key={i} style={f.blocking ? styles.danger : styles.amber}>
                {f.message}
              </Text>
            ))}
            {tooMany ? <Text style={styles.danger}>{COPY.paste.tooMany(MAX_LINEUP_LINES)}</Text> : null}
            {nearMatches.length > 0 ? (
              <>
                <Text style={styles.muted}>{COPY.paste.nearHeading}</Text>
                {nearMatches.map((m) => {
                  const on = sameAs[m.line] === m.existingId;
                  return (
                    <View key={m.line} style={styles.nearRow}>
                      <Text style={styles.body}>{m.name}</Text>
                      <AppPressable
                        style={[styles.chip, on && styles.chipOn]}
                        disabled={!editable}
                        onPress={() =>
                          setSameAs((prev) => {
                            const next = { ...prev };
                            if (next[m.line] === m.existingId) delete next[m.line];
                            else next[m.line] = m.existingId;
                            return next;
                          })
                        }
                        accessibilityRole="button"
                        accessibilityLabel={COPY.paste.sameAs(m.existingName)}
                        accessibilityState={{ selected: on, disabled: !editable }}
                      >
                        <Text style={[styles.chipText, on && styles.chipTextOn]}>{COPY.paste.sameAs(m.existingName)}</Text>
                      </AppPressable>
                    </View>
                  );
                })}
              </>
            ) : null}
          </View>
        ) : null}
        {confirmRemoval && merge ? (
          <Text style={styles.danger} accessibilityRole="alert">
            {COPY.paste.confirmRemoval(merge.summary.removed, marksPhrase(droppedByMerge))}
          </Text>
        ) : null}
        <View style={styles.buttonRow}>
          <ActionButton label={COPY.paste.cancel} onPress={() => setDialog(null)} secondary />
          <ActionButton label={dialog === 'edit' ? COPY.paste.update : mode === 'replace' ? COPY.paste.replace : COPY.paste.apply} onPress={apply} disabled={!canApply} />
        </View>
      </DialogShell>

      <DialogShell visible={textEdit !== null} onClose={() => setTextEdit(null)} cardStyle={styles.card} scroll contentStyle={styles.cardContent}>
        <Text style={styles.title} accessibilityRole="header">
          {textEdit?.kind === 'posterName' ? COPY.posterTitle : COPY.renameTitle}
        </Text>
        <TextField
          value={textEdit?.value ?? ''}
          editable={editable}
          error={textEdit?.error ?? undefined}
          accessibilityLabel={textEdit?.kind === 'posterName' ? COPY.posterLabel : COPY.renameLabel}
          onChangeText={(v) => setTextEdit((prev) => (prev ? { ...prev, value: v, error: null } : prev))}
        />
        {textEdit?.kind === 'rename' ? <Text style={styles.muted}>{COPY.renameHint(sep)}</Text> : null}
        <View style={styles.buttonRow}>
          <ActionButton label={COPY.cancelButton} onPress={() => setTextEdit(null)} secondary />
          <ActionButton label={COPY.save} onPress={commitText} disabled={!editable} />
        </View>
      </DialogShell>

      <DialogShell visible={choice !== null} onClose={() => setChoice(null)} cardStyle={styles.card} scroll contentStyle={styles.cardContent}>
        <Text style={styles.title} accessibilityRole="header">
          {choice?.title}
        </Text>
        {choice?.message ? <Text style={styles.muted}>{choice.message}</Text> : null}
        {choice?.options.map((o) => (
          <AppPressable
            key={o.value}
            style={styles.option}
            onPress={() => {
              const pick = choice.onPick;
              setChoice(null);
              pick(o.value);
            }}
            accessibilityRole="button"
            accessibilityLabel={o.label}
            accessibilityState={{ selected: !!o.selected }}
          >
            <Text style={[styles.body, o.selected && styles.chipTextOn]}>{o.label}</Text>
          </AppPressable>
        ))}
        <ActionButton label={COPY.cancelButton} onPress={() => setChoice(null)} secondary />
      </DialogShell>

      <DialogShell visible={matchFor !== null} onClose={() => setMatchFor(null)} cardStyle={styles.card} scroll contentStyle={styles.cardContent}>
        <Text style={styles.title} accessibilityRole="header">
          {COPY.match.title}
        </Text>
        <Text style={styles.muted}>{COPY.match.description}</Text>
        {matchCandidates.length === 0 ? <Text style={styles.muted}>{COPY.match.none}</Text> : null}
        {matchCandidates.map((c) => {
          const byName =
            matchFor !== null &&
            (cover[rowKey(lineup[matchFor]!, matchFor)]?.setIds ?? []).includes(c.setId) &&
            !linked.includes(c.setId);
          const checked = byName || linked.includes(c.setId);
          const off = !editable || byName || (!checked && linked.length >= 10);
          const text = `${c.names.join(` ${sep} `)} · ${setWhen(c.setId, c.dayIndex)}${byName ? COPY.match.sameName : ''}`;
          return (
            <AppPressable
              key={c.setId}
              style={styles.option}
              disabled={off}
              onPress={() => setLinked((prev) => (checked ? prev.filter((id) => id !== c.setId) : [...prev, c.setId]))}
              accessibilityRole="checkbox"
              accessibilityLabel={text}
              accessibilityState={{ checked, disabled: off }}
            >
              <Text style={styles.body}>{`${checked ? '[x]' : '[ ]'} ${text}`}</Text>
            </AppPressable>
          );
        })}
        <View style={styles.buttonRow}>
          <ActionButton label={COPY.cancelButton} onPress={() => setMatchFor(null)} secondary />
          <ActionButton label={COPY.match.save} onPress={saveLinks} disabled={!editable} />
        </View>
      </DialogShell>

      <ConfirmDialog
        visible={confirm !== null}
        title={confirm?.title ?? ''}
        message={confirm?.message ?? ''}
        confirmLabel={confirm?.confirmLabel ?? COPY.confirmRemove.confirm}
        destructive
        onConfirm={() => {
          confirm?.run();
          setConfirm(null);
        }}
        onCancel={() => setConfirm(null)}
      />
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  section: {
    gap: t.spacing[2],
    paddingTop: t.spacing[4],
    borderTopWidth: 1,
    borderTopColor: t.colors.border.default,
  },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: t.spacing[2] },
  heading: { ...typeStyle('label', 600), color: t.colors.text.primary },
  body: { ...typeStyle('body'), color: t.colors.text.primary },
  muted: { ...typeStyle('caption'), color: t.colors.text.muted },
  amber: { ...typeStyle('caption'), color: t.colors.accent.amber },
  danger: { ...typeStyle('caption'), color: t.colors.text.danger },
  struck: { textDecorationLine: 'line-through', color: t.colors.text.muted },
  buttonRow: { flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing[2] },
  button: {
    minHeight: 44,
    borderRadius: t.radii.default,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[2],
  },
  buttonPrimary: { backgroundColor: t.colors.accent.aqua },
  buttonPrimaryText: { ...typeStyle('label', 600), color: t.colors.text.onLightAccent },
  buttonSecondary: { backgroundColor: t.colors.bg.primary, borderWidth: 1, borderColor: t.colors.border.light },
  buttonSecondaryText: { ...typeStyle('label', 600), color: t.colors.text.primary },
  buttonDanger: { backgroundColor: t.colors.accent.coralStrong },
  buttonDangerText: { ...typeStyle('label', 600), color: t.colors.text.onAccent },
  disabled: { opacity: 0.5 },
  notice: {
    gap: t.spacing[1],
    padding: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
  },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing[2] },
  chip: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: t.spacing[3],
    borderRadius: t.radii.default,
    backgroundColor: t.colors.bg.primary,
  },
  chipOn: { backgroundColor: t.colors.ring.aqua },
  chipText: { ...typeStyle('label'), color: t.colors.text.muted },
  chipTextOn: { color: t.colors.accent.aqua },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    padding: t.spacing[2],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
  },
  rowText: { flex: 1, gap: t.spacing[1] },
  rowName: { ...typeStyle('body', 600), color: t.colors.text.primary },
  card: {
    width: '100%',
    maxWidth: 440,
    backgroundColor: t.colors.bg.secondary,
    borderRadius: t.radii.lg,
    borderWidth: 1,
    borderColor: t.colors.border.light,
    padding: t.spacing[5],
    maxHeight: '90%',
  },
  cardContent: { gap: t.spacing[3] },
  title: { ...typeStyle('title'), color: t.colors.text.primary },
  toggle: { minHeight: 44, justifyContent: 'center' },
  option: { minHeight: 48, justifyContent: 'center', paddingVertical: t.spacing[2] },
  previewBox: { gap: t.spacing[1] },
  nearRow: { gap: t.spacing[1] },
}));
