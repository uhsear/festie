import React, { useEffect, useRef, useState } from 'react';
import { lineupImportApi } from '@festie/shared/services/lineupImport';
import { matchArtists } from '@festie/shared/services';
import {
  lineupRowLimitProblem,
  lineupSizeProblem,
  defaultMapping,
  defaultUpdateExisting,
  groupPlanRows,
  importBlocked,
  looksLikeHeader,
  missingFromFileNote,
  parseLineupTable,
  parseNameList,
  planSummary,
  toImportRows,
  withArtistChoice,
  updateOffBanner,
  LINEUP_IMPORT_FIELDS,
  LINEUP_STATUS_LABEL,
  type LineupColumnMapping,
  type LineupImportCommitResult,
  type LineupImportField,
  type LineupImportPlan,
  type LineupImportPlanRow,
  type LineupImportRow,
} from '@festie/shared/utils/lineupImport';
import type { TimeReleasePanelData } from '@festie/shared/utils/timeReleases';
import { useUnsavedChangesGuard } from '../../hooks/useUnsavedChangesGuard';
import { readTextFile } from '../../lib/textFile';
import { useToast } from '../../lib/toastContext';
import { STICKY_BAR_CONTROLS, stickyBarRef } from '../../lib/stickyBar';
import Checkbox from '../ui/Checkbox';
import ConfirmDialog from '../ui/ConfirmDialog';
import LineupImportHistory from './LineupImportHistory';
import type { FestivalScope } from '@festie/shared/services/festivalAdmin';
import SetTimeReleasePanel from './SetTimeReleasePanel';
import LineupImportMap from './LineupImportMap';
import LineupImportResult from './LineupImportResult';
import LineupImportSource from './LineupImportSource';
import { downloadText, inputClass, primaryButton, secondaryButton, slug } from './lineupImportShared';
import { PANEL_CLASS } from './adminStyles';

interface LineupImportProps {
  festivalId: string;
  festivalName: string;
  /** An import was committed or undone, so any copy of the festival the parent holds is old. */
  onSaved?: () => void;
  onDone?: () => void;
  /** `manage` runs the import through the organizer API and leaves out the admin-only panels. */
  scope?: FestivalScope;
  /** An owner of a verified organization may announce the lineup of its own festival. */
  canAnnounce?: boolean;
}

type Step = 'source' | 'map' | 'preview' | 'result';

// Below md each row stacks as a card: the data-label shows the column name the hidden header would give.
const cell = 'block md:table-cell px-3 py-1 md:py-2 before:content-[attr(data-label)":_"] before:text-text-muted md:before:content-none';

const STEP_TITLE: Record<Step, string> = {
  source: 'Step 1 of 4: add your lineup',
  map: 'Step 2 of 4: match columns',
  preview: 'Step 3 of 4: preview',
  result: 'Step 4 of 4: done',
};

const SAVE_AS_CSV = 'Open your sheet in Excel, choose File, then Save As, and pick CSV UTF-8. Then choose that file here.';

/** The cells to check by eye: one for each letter outside plain English, so a short list shows every such letter. */
function cellsWithSpecialLetters(text: string): string[] {
  const seen = new Set<string>();
  // A no-break space counts too: Excel's "CSV (MS-DOS)" writes á as that byte. The parser trims it, so U+FFFD stands in.
  return parseLineupTable(text.replaceAll('\u00a0', '\ufffd'))
    .rows.flat()
    .filter((value) => {
      if (/^[\s\ufffd]*$/.test(value)) return false;
      const fresh = (value.match(/[^ -~\s]/g) ?? []).filter((letter) => !seen.has(letter));
      fresh.forEach((letter) => seen.add(letter));
      return fresh.length > 0;
    })
    .map((value) => value.replaceAll('\ufffd', ' ').trim());
}

/**
 * Lineup import wizard: source, column match, server-checked preview, result.
 * The server plans every check; the admin approves the plan, then commits the
 * same rows.
 */
export default function LineupImport({ festivalId, festivalName, onSaved, onDone, scope = 'admin', canAnnounce = false }: LineupImportProps) {
  const [step, setStep] = useState<Step>('source');
  const [text, setText] = useState('');
  const [table, setTable] = useState<string[][]>([]);
  const [lines, setLines] = useState<number[]>([]);
  const [hasHeader, setHasHeader] = useState(true);
  const [mapping, setMapping] = useState<LineupColumnMapping>({});
  const [rows, setRows] = useState<LineupImportRow[]>([]);
  const [plan, setPlan] = useState<LineupImportPlan | null>(null);
  const [updateExisting, setUpdateExisting] = useState(false);
  const [createMissing, setCreateMissing] = useState(true);
  const [moveDays, setMoveDays] = useState(false);
  const [listMode, setListMode] = useState(false);
  // Rows where the admin chose "Create new" over a "Did you mean" suggestion.
  const [keepNew, setKeepNew] = useState<Set<number>>(new Set());
  const [result, setResult] = useState<LineupImportCommitResult | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [historyKey, setHistoryKey] = useState(0);
  // Names in the preview that fit an artist Festie already has, and those that fit more than one.
  const [nameMatches, setNameMatches] = useState<{ matching: number; pick: string[] } | null>(null);
  const [releases, setReleases] = useState<TimeReleasePanelData | null>(null);
  // Whether the last checked mapping had a set_id column. Update turns on by default only when that changes.
  const checkedWithSetId = useRef<boolean | null>(null);
  // A chosen file whose letters are a guess waits for a yes to its names. They stay while the question fades out.
  const [unsure, setUnsure] = useState({ open: false, text: '', names: '' });
  // Why the last chosen file was not added. It stays in the page, because the steps are too long for a toast.
  const [fileProblem, setFileProblem] = useState('');
  const { toast, toastError } = useToast();
  const { guardDialog } = useUnsavedChangesGuard(step !== 'result' && text.trim() !== '', { name: festivalName });
  // Each step change moves focus to the step heading, so a screen reader hears it and the page shows it.
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    stepHeading.current?.focus();
    stepHeading.current?.scrollIntoView?.({ block: 'start' });
  }, [step]);

  /** Toasts an input limit message. True when there was one. */
  const refused = (problem: string | null) => {
    if (problem) toast(problem, 'error');
    return problem !== null;
  };

  const applyHeader = (header: boolean, data = table) => {
    setHasHeader(header);
    setMapping(defaultMapping(data, header));
  };

  const changeText = (value: string) => {
    setText(value);
    setFileProblem('');
  };

  const handleChooseFile = async (file: File | undefined) => {
    if (!file) return;
    setFileProblem('');
    if (refused(lineupSizeProblem(file.size))) return;
    const read = await readTextFile(file);
    if (read.kind === 'workbook') return setFileProblem(`This is a spreadsheet file, not a CSV. ${SAVE_AS_CSV}`);
    if (read.kind === 'unreadable') return setFileProblem(`Couldn't read the letters in this file. ${SAVE_AS_CSV}`);
    const names = read.sure ? '' : cellsWithSpecialLetters(read.text).join(', ');
    if (names) return setUnsure({ open: true, text: read.text, names });
    changeText(read.text);
  };

  const handleNext = () => {
    if (!text.trim()) return toast('Paste some lineup data first', 'error');
    if (refused(lineupSizeProblem(new Blob([text]).size))) return;
    const parsed = parseLineupTable(text);
    if (parsed.rows.length === 0) return toast('No rows found in that data.', 'error');
    checkedWithSetId.current = null;
    setTable(parsed.rows);
    setLines(parsed.lines);
    applyHeader(looksLikeHeader(parsed.rows[0] ?? []), parsed.rows);
    // A badly quoted file gives hundreds of errors, too many for a toast. The first one usually causes the rest.
    const [firstError, ...moreErrors] = parsed.errors;
    if (firstError) toast(moreErrors.length ? `${firstError} (and ${moreErrors.length} more)` : firstError, 'error');
    setStep('map');
  };

  /** The import saves names only, so a name that fits two artists cannot be picked here: list it for the set editor. */
  const checkNames = async (checked: LineupImportPlan) => {
    const names = [...new Set(checked.rows.flatMap((r) => r.artists).map((n) => n.trim()).filter(Boolean))];
    setNameMatches(null);
    // The match route is admin-only. The server resolves the names when the import commits.
    if (names.length === 0 || scope === 'manage') return;
    try {
      const found = [];
      for (let i = 0; i < names.length; i += 500) found.push(...(await matchArtists(names.slice(i, i + 500).map((name) => ({ name })))));
      setNameMatches({
        matching: found.filter((f) => f.outcome !== 'new').length,
        pick: found.filter((f) => f.outcome === 'pick').map((f) => f.name),
      });
    } catch (err) {
      // The server still resolves the names when the import commits.
      console.warn('Could not match the imported names', err);
    }
  };

  const runPreview = async (nextRows: LineupImportRow[], update = updateExisting, create = createMissing, move = moveDays) => {
    if (nextRows.length === 0) {
      toast('No rows left to import.', 'error');
      setStep('source');
      return;
    }
    setLoading(true);
    try {
      const checked = await lineupImportApi.preview(festivalId, {
        rows: nextRows,
        updateExisting: update,
        createMissing: create,
        ...(move ? { moveDays: true } : {}),
      }, scope);
      setPlan(checked);
      setStep('preview');
      void checkNames(checked);
    } catch (err: unknown) {
      toastError(err, "Couldn't check the rows. Try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleCheckRows = () => {
    const nextRows = toImportRows(table, mapping, hasHeader, lines);
    if (refused(lineupRowLimitProblem(nextRows.length, 'rows'))) return;
    const hasSetId = mapping.setId !== undefined;
    const update = checkedWithSetId.current === hasSetId ? updateExisting : defaultUpdateExisting(mapping);
    checkedWithSetId.current = hasSetId;
    setListMode(false);
    setRows(nextRows);
    setUpdateExisting(update);
    void runPreview(nextRows, update);
  };

  // A pasted list of names has no columns to match: each line becomes an announced name.
  const handleCheckList = () => {
    if (!text.trim()) return toast('Paste some lineup data first', 'error');
    if (refused(lineupSizeProblem(new Blob([text]).size))) return;
    const nextRows = parseNameList(text);
    if (nextRows.length === 0) return toast('No names found in that data.', 'error');
    if (refused(lineupRowLimitProblem(nextRows.length, 'names'))) return;
    checkedWithSetId.current = null;
    setListMode(true);
    setUpdateExisting(false);
    setRows(nextRows);
    void runPreview(nextRows, false);
  };

  const chooseArtist = (row: number, position: number, artistId: string) => {
    if (!artistId) return;
    const next = withArtistChoice(rows, row, position, artistId);
    setRows(next);
    void runPreview(next);
  };

  const applySuggestion = (row: number, suggestion: string) => {
    const next = rows.map((r) => (r.row === row ? { ...r, artist: suggestion } : r));
    setRows(next);
    void runPreview(next);
  };

  const turnOnUpdate = () => {
    setUpdateExisting(true);
    void runPreview(rows, true, createMissing);
  };

  const editCell = (row: number, field: LineupImportField, value: string) =>
    setRows((prev) => prev.map((r) => (r.row === row ? { ...r, [field]: value } : r)));

  const removeRow = (row: number) => {
    const next = rows.filter((r) => r.row !== row);
    setRows(next);
    void runPreview(next);
  };

  const handleCommit = async () => {
    setLoading(true);
    try {
      const res = await lineupImportApi.commit(festivalId, { rows, updateExisting, createMissing, ...(moveDays ? { moveDays: true } : {}) }, scope);
      setConfirmOpen(false);
      if (res.committed) {
        setResult(res.result);
        setStep('result');
        setHistoryKey((k) => k + 1);
        onSaved?.();
      } else {
        setPlan(res.plan);
        setStep('preview');
        toast('The lineup changed since your preview. Check the rows again.', 'error');
      }
    } catch (err: unknown) {
      setConfirmOpen(false);
      toastError(err, "Couldn't import the lineup. Try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleExport = async () => {
    try {
      downloadText(`${slug(festivalName)}-lineup.csv`, await lineupImportApi.exportCsv(festivalId, scope));
    } catch (err: unknown) {
      toastError(err, "Couldn't export the lineup. Try again.");
    }
  };

  const reset = () => {
    changeText('');
    setTable([]);
    setLines([]);
    setRows([]);
    setPlan(null);
    setResult(null);
    setListMode(false);
    setKeepNew(new Set());
    setStep('source');
  };



  // The Warnings group repeats rows from the outcome groups, so it shows the warnings only and no controls.
  const renderWarnings = (r: LineupImportPlanRow) => (
    <>
      {r.warnings.map((w) => (
        <p key={w} className="text-text-muted">{w}</p>
      ))}
    </>
  );

  const renderNotes = (r: LineupImportPlanRow, source: LineupImportRow | undefined) => (
    <>
      {r.changes.map((c) => (
        <p key={c}>{c}</p>
      ))}
      {r.displayName && <p className="text-text-muted">Poster name kept: {r.displayName}</p>}
      {r.warnings.map((w) => (
        <p key={w} className="text-text-muted">{w}</p>
      ))}
      {r.errors.map((e) => (
        <p key={`${e.field}-${e.message}`} className="text-text-danger">{e.message}</p>
      ))}
      {/* One input per cell: a set that overlaps several others has several messages for one start time. */}
      {source &&
        LINEUP_IMPORT_FIELDS.filter(({ field }) => r.errors.some((e) => e.field === field && e.code !== 'needs_choice')).map(({ field, label }) => (
          <label key={field} className="block text-xs text-text-muted">
            {label}
            <input
              className={`${inputClass} mt-1`}
              aria-label={`Row ${r.row} ${field}`}
              list={field === 'day' ? 'lineup-import-days' : field === 'stage' ? 'lineup-import-stages' : undefined}
              value={source[field] ?? ''}
              onChange={(ev) => editCell(r.row, field, ev.target.value)}
            />
          </label>
        ))}
      {(r.resolutions ?? []).map((x, i) =>
        x.outcome === 'needs_choice' ? (
          <label key={`${x.name}-${i}`} className="block text-sm text-text-primary">
            {`Which ${x.name}?`}
            <select
              className={`${inputClass} mt-1`}
              aria-label={`Row ${r.row} artist ${x.name}`}
              value=""
              disabled={loading}
              onChange={(ev) => chooseArtist(r.row, i, ev.target.value)}
            >
              <option value="">Choose an artist</option>
              {(x.candidates ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {`${x.name} (${c.label || 'no note'})${c.hint ? ` ${c.hint}` : ''}`}
                </option>
              ))}
            </select>
          </label>
        ) : x.outcome === 'did_you_mean' && x.suggestion && !keepNew.has(r.row) ? (
          <div key={`${x.name}-${i}`} className="flex flex-wrap items-center gap-2 text-sm">
            <button type="button" className="inline-flex items-center min-h-11 text-accent-aqua underline" onClick={() => applySuggestion(r.row, x.suggestion!)}>
              {`Use ${x.suggestion}`}
            </button>
            <button
              type="button"
              className="inline-flex items-center min-h-11 text-text-muted underline"
              onClick={() => setKeepNew((prev) => new Set(prev).add(r.row))}
            >
              Create new
            </button>
          </div>
        ) : null,
      )}
      {r.status === 'error' && (
        <button type="button" className="inline-flex items-center min-h-11 text-xs text-text-danger underline" onClick={() => removeRow(r.row)}>
          Remove row
        </button>
      )}
    </>
  );

  const renderPreview = (p: LineupImportPlan) => {
    const blocked = importBlocked(p);
    const groups = groupPlanRows(p);
    const updateBanner = updateOffBanner(p.counts, updateExisting);
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          {groups.map((g) => (
            <span key={g.key} className="px-3 py-1 rounded-full bg-bg-card border border-glass-border text-sm text-text-primary">
              {g.label} {g.rows.length}
            </span>
          ))}
        </div>
        {nameMatches && nameMatches.matching > 0 && (
          <div role="status" className="space-y-1 text-sm text-text-primary">
            <p>
              {nameMatches.matching} {nameMatches.matching === 1 ? 'name matches an artist' : 'names match artists'} already in Festie.
            </p>
            {nameMatches.pick.length > 0 && (
              <p className="text-accent-amber">
                {nameMatches.pick.join(', ')}: more than one artist has {nameMatches.pick.length === 1 ? 'this name' : 'these names'}. Choose{' '}
                {nameMatches.pick.length === 1 ? 'it' : 'each'} in the rows below.
              </p>
            )}
          </div>
        )}
        {p.newStages.length > 0 && (
          <p className="text-sm text-text-muted">New stages: {p.newStages.map((s) => s.name).join(', ')}</p>
        )}
        {p.newDays.length > 0 && (
          <p className="text-sm text-text-muted">
            New days: {p.newDays.map((d) => `${d.label} (${d.date})`).join(', ')}
          </p>
        )}
        {updateBanner && (
          <div role="status" className="flex flex-wrap items-center gap-3 bg-accent-aqua/10 border border-accent-aqua/30 rounded-xl p-3 text-sm text-text-primary">
            <span>{updateBanner}</span>
            <button type="button" className={secondaryButton} disabled={loading} onClick={turnOnUpdate}>
              Turn on Update
            </button>
          </div>
        )}
        <div className="space-y-2">
          <Checkbox
            label="Update sets that match"
            checked={updateExisting}
            disabled={loading}
            onChange={(e) => {
              setUpdateExisting(e.target.checked);
              void runPreview(rows, e.target.checked, createMissing);
            }}
          />
          <p className="text-xs text-text-muted">
            Sets match by artist and day. When this is off, matching sets stay as they are.
          </p>
          <Checkbox
            label="Create new stages and days"
            checked={createMissing}
            disabled={loading}
            onChange={(e) => {
              setCreateMissing(e.target.checked);
              void runPreview(rows, updateExisting, e.target.checked);
            }}
          />
          <Checkbox
            label="Move sets to the day in the file"
            checked={moveDays}
            disabled={loading}
            onChange={(e) => {
              setMoveDays(e.target.checked);
              void runPreview(rows, updateExisting, createMissing, e.target.checked);
            }}
          />
          <p className="text-xs text-text-muted">
            For rows with a set id. When this is off, a row with another day is skipped and the other rows still import.
          </p>
        </div>
        {p.problems.length > 0 && (
          <div role="alert" className="bg-accent-coral/20 border border-accent-coral/30 rounded-xl p-4">
            <ul className="space-y-1 text-sm text-text-danger">
              {p.problems.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </div>
        )}
        <datalist id="lineup-import-days">
          {p.days.map((d) => (
            <option key={d} value={d} />
          ))}
        </datalist>
        <datalist id="lineup-import-stages">
          {p.stages.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
        <div className={`${PANEL_CLASS} overflow-x-auto`}>
          <table className="block md:table w-full text-sm">
            <caption className="sr-only">Lineup import preview</caption>
            <thead className="hidden md:table-header-group">
              <tr className="border-b border-glass-border">
                {['Row', 'Status', 'Artists', 'Day', 'Stage', 'Start', 'End', 'Notes'].map((h) => (
                  <th key={h} className="px-3 py-2 text-left text-text-muted font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            {groups
              .filter((g) => g.rows.length > 0)
              .map((g) => (
                <tbody key={g.key} className="block md:table-row-group divide-y divide-glass-border">
                  <tr className="block md:table-row bg-bg-primary/60">
                    <th colSpan={8} scope="colgroup" className="block md:table-cell px-3 py-2 text-left text-text-primary font-medium">
                      {g.label} ({g.rows.length})
                    </th>
                  </tr>
                  {g.rows.map((r) => (
                    <tr key={`${g.key}-${r.row}`} className={`block md:table-row align-top ${r.status === 'error' ? 'bg-accent-coral/10' : ''}`}>
                      <td className={cell} data-label="Row">{r.row}</td>
                      <td className={cell} data-label="Status">{LINEUP_STATUS_LABEL[r.status]}</td>
                      <td className={cell} data-label="Artists">{r.artists.join(' b2b ') || '—'}</td>
                      <td className={cell} data-label="Day">{r.dayLabel ?? (r.target === 'announced' ? 'Announced' : '—')}</td>
                      <td className={cell} data-label="Stage">{r.stageName ?? '—'}</td>
                      <td className={cell} data-label="Start">{r.target === 'announced' ? '—' : (r.startTime ?? 'TBA')}</td>
                      <td className={cell} data-label="End">{r.target === 'announced' ? '—' : (r.endTime ?? 'TBA')}</td>
                      <td className={`${cell} space-y-1`} data-label="Notes">{g.key === 'warnings' ? renderWarnings(r) : renderNotes(r, rows.find((x) => x.row === r.row))}</td>
                    </tr>
                  ))}
                </tbody>
              ))}
          </table>
        </div>
        {p.counts.error > 0 && (
          <button type="button" className={secondaryButton} disabled={loading} onClick={() => void runPreview(rows)}>
            Check again
          </button>
        )}
        {(p.unmatchedActs ?? []).length > 0 && (
          <details open={(p.unmatchedActs ?? []).length <= 5} className="text-sm text-accent-amber rounded-xl border border-accent-amber/40 p-3">
            <summary>
              {(p.unmatchedActs ?? []).length} announced {(p.unmatchedActs ?? []).length === 1 ? 'act matches' : 'acts match'} no set on the
              days this import fills. Fix the spelling in your file, or link the set by hand with Matches set… after the import.
            </summary>
            <ul className="mt-2 space-y-1">
              {(p.unmatchedActs ?? []).map((a) => (
                <li key={a.entryId}>
                  {a.name} ({a.dayLabel})
                </li>
              ))}
            </ul>
          </details>
        )}
        {p.missingFromFile.length > 0 && (
          <details className="text-sm text-text-muted">
            <summary>
              {missingFromFileNote(p.missingFromFile.length)}
            </summary>
            <ul className="mt-2 space-y-1">
              {p.missingFromFile.map((m) => (
                <li key={m.setId}>
                  {m.artist} ({m.dayLabel})
                </li>
              ))}
            </ul>
          </details>
        )}
        {/* -bottom-4 cancels the scroller's py-4 so no content shows below the docked bar. */}
        <div ref={stickyBarRef} className={`sticky -bottom-4 z-10 flex flex-wrap items-center gap-3 border-t border-glass-border bg-bg-primary px-2 pb-2 pt-3 ${STICKY_BAR_CONTROLS}`}>
          <button type="button" className={secondaryButton} onClick={() => setStep(listMode ? 'source' : 'map')}>
            Back
          </button>
          <button type="button" className={primaryButton} disabled={loading || blocked} onClick={() => setConfirmOpen(true)}>
            Import
          </button>
          {loading && (
            <span role="status" className="text-sm text-text-muted">
              Checking the rows…
            </span>
          )}
          {blocked && p.counts.error > 0 && (
            <span className="text-sm text-text-danger">
              Fix or remove the {p.counts.error} {p.counts.error === 1 ? 'row' : 'rows'} with errors to continue.
            </span>
          )}
        </div>
      </div>
    );
  };


  return (
    <div className="space-y-8">
      <div className="space-y-4">
        <h2 className="type-heading text-text-primary">Import lineup into {festivalName}</h2>
        <h3 ref={stepHeading} tabIndex={-1} className="text-sm font-medium text-text-muted outline-none focus-visible:ring-2 focus-visible:ring-accent-aqua">
          {STEP_TITLE[step]}
        </h3>
        {step === 'source' && (
          <LineupImportSource
            text={text}
            onTextChange={changeText}
            onChooseFile={(file) => void handleChooseFile(file)}
            fileProblem={fileProblem}
            onExport={() => void handleExport()}
            onNext={handleNext}
            onCheckList={handleCheckList}
            loading={loading}
            organizer={scope === 'manage'}
          />
        )}
        {step === 'map' && (
          <LineupImportMap
            table={table}
            hasHeader={hasHeader}
            mapping={mapping}
            loading={loading}
            onHeaderChange={applyHeader}
            onMappingChange={setMapping}
            onBack={() => setStep('source')}
            onCheck={handleCheckRows}
          />
        )}
        {step === 'preview' && plan && renderPreview(plan)}
        {step === 'result' && result && (
          <LineupImportResult result={result} festivalName={festivalName} onReset={reset} onDone={onDone} />
        )}
      </div>
      {scope === 'admin' && <SetTimeReleasePanel festivalId={festivalId} refreshKey={historyKey} onLoaded={setReleases} />}
      <LineupImportHistory
        festivalId={festivalId}
        festivalName={festivalName}
        refreshKey={historyKey}
        onUndone={(importId) => {
          // The result panel must not report an import that is gone. A new file in progress stays.
          if (result?.importId === importId) reset();
          onSaved?.();
        }}
        releases={releases}
        scope={scope}
        canAnnounce={canAnnounce}
      />
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Import lineup?"
        description={`${plan ? planSummary(plan.counts, updateExisting) : ''} You can undo this import from Import history.`}
        confirmLabel="Import"
        busy={loading}
        onConfirm={handleCommit}
      />
      <ConfirmDialog
        open={unsure.open}
        onOpenChange={(open) => {
          if (open) return;
          setUnsure((prev) => ({ ...prev, open: false }));
          setFileProblem(`The file was not added. ${SAVE_AS_CSV}`);
        }}
        title="Are these names right?"
        // The names come first: with large text on a small phone only the first lines show above the buttons.
        description={`Festie reads: ${unsure.names}. This file does not say how it stores letters like ö.`}
        confirmLabel="Yes, use them"
        cancelLabel="No"
        onConfirm={() => {
          changeText(unsure.text);
          setUnsure((prev) => ({ ...prev, open: false }));
        }}
      />
      {guardDialog}
    </div>
  );
}
