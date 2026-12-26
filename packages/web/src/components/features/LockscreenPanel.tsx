import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { selectMyPicks, useAuthStore, useCrewStore, useFestivalStore } from '@festie/shared/stores';
import { useCrewOverlapStatus, useFestivalEnded } from '@festie/shared/hooks';
import { PRIORITY_LABEL } from '@festie/shared/constants';
import {
  LOCKSCREEN_PRESETS,
  buildLockscreenPictures,
  defaultScheduleImageDay,
  lockscreenSizeFromScreen,
  setsSpanLabel,
} from '@festie/shared/utils';
import type { LockscreenCanvas, LockscreenMode, LockscreenTheme } from '@festie/shared/utils';
import type { FestivalSet } from '@festie/shared/types';
import type { Priority } from '@festie/shared/types';
import Button from '../ui/Button';
import Switch from '../ui/Switch';
import Select from '../ui/Select';
import LockscreenPoster from './LockscreenPoster';
import { captureAndShareImages } from '../../lib/shareImage';
import { useToast } from '../../lib/toastContext';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';

/**
 * Preview width, smaller on a short window, so the day, the preview and Save stand together on the first screen.
 * `taken` is the height in px of the rows that stand between the preview and Save.
 */
export const previewWidth = (max: number, { width, height }: { width: number; height: number }, taken = 0) =>
  Math.max(96, Math.min(max, Math.round(((window.innerHeight * 0.9 - 274 - taken) * width) / height)));
const HAS_TIME = /^\d{1,2}:\d{2}$/;
const PRIORITIES: Priority[] = ['must', 'want-to-see', 'maybe'];
const MODES: Array<{ value: LockscreenMode; label: string }> = [
  { value: 'picks', label: 'My picks' },
  { value: 'full', label: 'Full lineup' },
  { value: 'stages', label: 'Stages' },
  { value: 'crew', label: 'Crew' },
];
type Clock = 'normal' | 'big' | 'widgets';
const CLOCKS: Array<{ value: Clock; label: string }> = [
  { value: 'normal', label: 'Normal' },
  { value: 'big', label: 'Big clock' },
  { value: 'widgets', label: 'Clock + widgets' },
];
const CANVASES: Array<{ value: LockscreenCanvas; label: string }> = [
  { value: 'lockscreen', label: 'Wallpaper' },
  { value: 'poster', label: 'Poster' },
];
const HINT_IOS =
  'Open Photos, tap Share, then Use as Wallpaper. Turn off Perspective Zoom and do not pinch. If notifications cover your schedule: Settings › Notifications › Display As › Count.';
const HINT_ANDROID =
  "Open Photos, tap ⋮ › Use as › Lock screen. Set lock-screen notifications to icons only so they don't cover the schedule.";
const OPTIONS_KEY = 'festie.lockscreen.options.v1';

interface SavedOptions {
  theme?: LockscreenTheme;
  priorities?: Priority[];
  clock?: Clock;
  canvas?: LockscreenCanvas;
}

/** Look options from the last visit; mode and phone size are never restored. */
function readSavedOptions(): SavedOptions {
  try {
    const o = JSON.parse(localStorage.getItem(OPTIONS_KEY) ?? '{}') as Record<string, unknown>;
    const list = Array.isArray(o.priorities) ? (o.priorities as unknown[]) : [];
    const priorities = PRIORITIES.filter((p) => list.includes(p));
    return {
      theme: o.theme === 'dark' || o.theme === 'light' ? o.theme : undefined,
      priorities: priorities.length ? priorities : undefined,
      clock: CLOCKS.some((c) => c.value === o.clock) ? (o.clock as Clock) : undefined,
      canvas: CANVASES.some((c) => c.value === o.canvas) ? (o.canvas as LockscreenCanvas) : undefined,
    };
  } catch (err) {
    console.warn('lock-screen: ignoring saved options', err);
    return {};
  }
}

// Selected is a solid accent fill with dark ink: a pale tint on the card ground was barely visible.
export const optionClass = (active: boolean) =>
  `rounded-full border px-3 min-h-11 text-xs font-semibold cursor-pointer transition-colors ${
    active ? 'border-accent-aqua bg-accent-aqua text-[var(--text-on-light-accent)]' : 'border-border text-text-secondary'
  }`;

/** A group heading: 12px caps, so it reads as a label and not as body text. */
export const GROUP_LABEL = 'block text-xs font-semibold uppercase tracking-wide text-text-secondary';

/** "Story, Saturday", directly above Save: on a phone the day and shape controls can be out of view there. */
export const WhatIsSaved = ({ shape, day }: { shape: string; day: string }) => (
  <p className="break-words text-center text-xs font-semibold text-text-primary">{`${shape}, ${day}`}</p>
);

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'festival';

export type DayChoice = number | 'all' | null;

interface LockscreenPanelProps {
  initialMode: LockscreenMode;
  lead?: ReactNode;
  /** The chosen day and its setter, when the dialog keeps it for its other shapes too. */
  day?: [DayChoice, (choice: DayChoice) => void];
}

/** Lock-screen options: what to show, theme, phone size, a page preview, and saving every page. */
export default function LockscreenPanel({ initialMode, lead, day }: LockscreenPanelProps) {
  const festival = useFestivalStore((s) => s.currentFestival);
  const sets = useFestivalStore((s) => s.sets);
  const stages = useFestivalStore((s) => s.stages);
  const days = useFestivalStore((s) => s.days);
  const selectedDay = useFestivalStore((s) => s.selectedDay);
  const hasCrew = useCrewStore((s) => s.activeCrew !== null);
  const crewOverlap = useCrewStore((s) => s.crewOverlap);
  const crewError = useCrewStore((s) => s.error);
  const selfUserId = useAuthStore((s) => s.user?.id);
  const { toast, toastError } = useToast();
  const picks = useFestivalStore(selectMyPicks) ?? undefined;

  const [mode, setMode] = useState<LockscreenMode>(initialMode === 'crew' && !hasCrew ? 'picks' : initialMode);
  const [saved] = useState(readSavedOptions);
  const [priorities, setPriorities] = useState<Priority[]>(saved.priorities ?? PRIORITIES);
  const [stageIds, setStageIds] = useState<string[]>(() => stages.map((s) => s.id));
  const ownDay = useState<DayChoice>(null);
  const [dayChoice, setDayChoice] = day ?? ownDay;
  const [theme, setTheme] = useState<LockscreenTheme>(saved.theme ?? 'dark');
  const [clock, setClock] = useState<Clock>(saved.clock ?? 'normal');
  const [gridCanvas, setGridCanvas] = useState<LockscreenCanvas>(saved.canvas ?? 'lockscreen');
  const [fromNow, setFromNow] = useState(false);
  const [savedAtMs, setSavedAtMs] = useState(() => Date.now());
  const [nowMs] = useState(() => Date.now());
  const [onePage, setOnePage] = useState(true);
  const [presetId, setPresetId] = useState('auto');
  const [pageIndex, setPageIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const captureRefs = useRef<Array<HTMLDivElement | null>>([]);

  const device = useMemo(() => lockscreenSizeFromScreen(screen.width, screen.height, window.devicePixelRatio || 1), []);

  useEffect(() => {
    try {
      localStorage.setItem(OPTIONS_KEY, JSON.stringify({ theme, priorities, clock, canvas: gridCanvas }));
    } catch (err) {
      console.warn('lock-screen: could not save options', err);
    }
  }, [theme, priorities, clock, gridCanvas]);
  const preset = LOCKSCREEN_PRESETS.find((p) => p.id === presetId);
  const size = preset ? { width: preset.width, height: preset.height } : device;
  const isPickMode = mode === 'picks' || mode === 'crew';
  // Picks have the Story and the print page for sharing, so only the grids come without the clock gap.
  const canvas: LockscreenCanvas = isPickMode ? 'lockscreen' : gridCanvas;
  const ended = useFestivalEnded();
  const crew = useCrewOverlapStatus(mode === 'crew', festival?.id);
  const crewLoaded = crew.status === 'ready';
  const crewWaiting = mode === 'crew' && crew.status === 'loading';

  const dayHasSets = useMemo(() => {
    const out = new Set<number>();
    for (const s of sets) {
      if (!HAS_TIME.test(s.startTime ?? '')) continue;
      const priority = picks?.[s.id];
      if (isPickMode && (!priority || !priorities.includes(priority))) continue;
      if (mode === 'stages' && !stageIds.includes(s.stageId)) continue;
      out.add(s.dayIndex ?? 0);
    }
    return out;
  }, [sets, picks, priorities, mode, isPickMode, stageIds]);
  const dayCount = Math.max(days.length, ...[...dayHasSets].map((d) => d + 1));
  const firstDay = [...dayHasSets].sort((a, b) => a - b)[0];
  // In pick modes, a day whose picks have all ended gives way to the next day with picks.
  const pickDay = isPickMode
    ? defaultScheduleImageDay({ sets, picks, selectedDay, days, nowMs, timeZone: festival?.timeZone })
    : null;
  const dayIndex: number | 'all' | null =
    dayChoice === 'all' && dayHasSets.size > 0
      ? 'all'
      : typeof dayChoice === 'number' && dayHasSets.has(dayChoice)
        ? dayChoice
        : pickDay != null && dayHasSets.has(pickDay)
          ? pickDay
          : dayHasSets.has(selectedDay)
            ? selectedDay
            : (firstDay ?? null);

  // One click to fit a multi-image picks day on one image by leaving out Maybe picks.
  const withoutMaybe = useMemo(() => priorities.filter((p) => p !== 'maybe'), [priorities]);
  const maybeCount =
    festival && mode === 'picks' && dayIndex !== null && priorities.includes('maybe') && withoutMaybe.length
      ? sets.filter(
          (s) => picks?.[s.id] === 'maybe' && HAS_TIME.test(s.startTime ?? '') && (dayIndex === 'all' || (s.dayIndex ?? 0) === dayIndex),
        ).length
      : 0;

  // Undefined outside crew mode, so news from the crew does not lay out the picture again.
  const overlap = mode === 'crew' ? crewOverlap : undefined;
  const draw = useCallback(
    (savedAt: Date) => {
      if (!festival || dayIndex === null) return null;
      const build = (only: Priority[]) =>
        buildLockscreenPictures({
          festival,
          sets,
          stages,
          days,
          picks,
          dayIndex,
          mode,
          priorities: only,
          stageIds: mode === 'stages' ? stageIds : null,
          crewOverlap: overlap,
          crewLoaded,
          selfUserId,
          theme,
          width: size.width,
          height: size.height,
          clock,
          canvas,
          fromMs: fromNow ? nowMs : undefined,
          timeZone: festival.timeZone,
          onePage,
          savedAt,
        });
      const model = build(priorities);
      return { model, fitsWithoutMaybe: maybeCount > 0 && model.pages.length >= 2 && build(withoutMaybe).pages.length === 1 };
    },
    [festival, sets, stages, days, picks, dayIndex, mode, priorities, withoutMaybe, maybeCount, stageIds, overlap, crewLoaded, selfUserId, theme, size.width, size.height, clock, canvas, fromNow, nowMs, onePage],
  );
  // The layout can take longer than a tap may wait, so the choice shows first, with the last picture beside it.
  const drawNow = useDeferredValue(draw);
  const drawn = useMemo(() => drawNow(new Date(savedAtMs)), [drawNow, savedAtMs]);
  const model = drawn?.model ?? null;
  /** The picture on screen is not yet the one that was asked for, so it must not be saved. */
  const drawing = drawNow !== draw;

  if (!festival) return null;
  const pages = model?.pages ?? [];
  const current = Math.min(pageIndex, Math.max(pages.length - 1, 0));
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const flip = <T,>(list: T[], v: T, set: (l: T[]) => void) => {
    const next = toggle(list, v);
    if (next.length > 0) set(next);
  };
  const isAndroid = /Android/i.test(navigator.userAgent);
  const isIos = /iPhone|iPad|iPod/i.test(navigator.userAgent);
  const dayLabel = (i: number) => days[i]?.label ?? `Day ${i + 1}`;

  const save = async () => {
    if (!model || pages.length === 0 || crewWaiting || drawing) return;
    setBusy(true);
    // Stamp the footer with the time of this save, then let React redraw the capture copies.
    setSavedAtMs(Date.now());
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const nodes = captureRefs.current.slice(0, pages.length).filter((n): n is HTMLDivElement => n !== null);
    try {
      const result = await captureAndShareImages(nodes, {
        width: model.width,
        height: model.height,
        filenames: pages.map((p, i) => `festie-${slug(festival.name)}-${slug(p.day)}-${mode}-${i + 1}of${pages.length}.png`),
        title: festival.name,
        backgroundColor: pages[0]!.poster.ground,
      });
      if (result === 'downloaded') {
        toast(pages.length === 1 ? 'Image saved to your downloads.' : `${pages.length} images saved to your downloads.`, 'success');
      }
    } catch (err) {
      toastError(err, "Couldn't make the image. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const setById = new Map(sets.map((s) => [s.id, s]));
  const pageSets = (pages[current]?.setIds ?? []).map((id) => setById.get(id)).filter((s): s is FestivalSet => s != null);
  const timedPicks = isPickMode
    ? sets.filter((s) => picks?.[s.id] && HAS_TIME.test(s.startTime ?? '') && (dayIndex === 'all' || (s.dayIndex ?? 0) === dayIndex)).length
    : 0;
  const shownPicks = pages.reduce((n, p) => n + p.setIds.length, 0);
  const statusLine = [
    // One image says its own day and hours; of several, the line tells which ones this image has.
    ...(pages.length > 1 ? [dayIndex === 'all' ? pages[current]!.day : '', setsSpanLabel(pageSets)] : []),
    isPickMode && shownPicks < timedPicks ? `Showing ${shownPicks} of ${timedPicks} picks` : '',
  ]
    .filter(Boolean)
    .join(' · ');
  // The page buttons and the chip are 44 px tall, the line is 16 px, and each has a gap of 16 px.
  const previewW = previewWidth(220, size, (pages.length > 1 ? 60 : 0) + (statusLine ? 32 : 0) + (drawn?.fitsWithoutMaybe ? 60 : 0));
  const scale = model ? previewW / model.width : 1;
  const deviceEstimated = !LOCKSCREEN_PRESETS.some((p) => p.width === device.width && p.height === device.height);
  const noPicksAtAll = isPickMode && !Object.keys(picks ?? {}).length;
  const noTimesYet = isPickMode && !sets.some((s) => picks?.[s.id] && HAS_TIME.test(s.startTime ?? ''));
  return (
    // Phones show the day, the preview and Save first and the options below. From md up the options sit left and the
    // preview with Save stays in view on the right, so changing an option never happens blind.
    <div className="flex flex-col gap-4 md:grid md:grid-cols-[minmax(0,1fr)_240px] md:gap-6">
      <div className="order-2 space-y-4 md:order-1">
      {lead}
      <span id="lockscreen-show" className={GROUP_LABEL}>
        Show
      </span>
      <div role="group" aria-labelledby="lockscreen-show" className="flex flex-wrap gap-2">
        {MODES.filter((m) => m.value !== 'crew' || hasCrew).map((m) => (
          <button
            key={m.value}
            type="button"
            aria-pressed={mode === m.value}
            className={optionClass(mode === m.value)}
            onClick={() => {
              setMode(m.value);
              setPageIndex(0);
            }}
          >
            {m.label}
          </button>
        ))}
      </div>

      {isPickMode && (
        <div role="group" aria-labelledby="lockscreen-include" className="flex flex-wrap items-center gap-2">
          <span id="lockscreen-include" className={GROUP_LABEL}>
            Include
          </span>
          {PRIORITIES.map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={priorities.includes(p)}
              className={optionClass(priorities.includes(p))}
              onClick={() => flip(priorities, p, setPriorities)}
            >
              {PRIORITY_LABEL[p]}
            </button>
          ))}
        </div>
      )}
      {mode === 'crew' && crew.status === 'error' && (
        <div className="space-y-2 text-sm text-text-secondary">
          <p>{`Couldn't load your crew's picks. ${crewError ?? 'Check your connection.'}`}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" type="button" onClick={crew.retry}>
              {RETRY_LABEL}
            </Button>
            <Button variant="secondary" size="sm" type="button" onClick={() => setMode('picks')}>
              Save without crew
            </Button>
          </div>
        </div>
      )}
      {mode === 'stages' && (
        <div role="group" aria-label="Stages" className="flex flex-wrap gap-2">
          {stages.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={stageIds.includes(s.id)}
              className={optionClass(stageIds.includes(s.id))}
              onClick={() => flip(stageIds, s.id, setStageIds)}
            >
              {s.name}
            </button>
          ))}
        </div>
      )}

      {isPickMode && !ended && (
        <div className="flex items-center justify-between gap-3 text-sm text-text-secondary">
          <span id="lockscreen-from-now">Only sets still to come</span>
          <Switch checked={fromNow} onChange={setFromNow} labelledBy="lockscreen-from-now" />
        </div>
      )}

      {!isPickMode && (
        <>
        <span id="lockscreen-canvas" className={GROUP_LABEL}>
          Made for
        </span>
        <div role="group" aria-labelledby="lockscreen-canvas" className="flex flex-wrap gap-2">
          {CANVASES.map((c) => (
            <button key={c.value} type="button" aria-pressed={canvas === c.value} className={optionClass(canvas === c.value)} onClick={() => setGridCanvas(c.value)}>
              {c.label}
            </button>
          ))}
        </div>
        </>
      )}

      {canvas === 'lockscreen' && (
        <>
        <span id="lockscreen-clock" className={GROUP_LABEL}>
          Your lock screen
        </span>
        <div role="group" aria-labelledby="lockscreen-clock" className="flex flex-wrap gap-2">
          {CLOCKS.map((c) => (
            <button key={c.value} type="button" aria-pressed={clock === c.value} className={optionClass(clock === c.value)} onClick={() => setClock(c.value)}>
              {c.label}
            </button>
          ))}
        </div>
        <p className="text-xs text-text-muted">Pick Big clock or Clock + widgets if your clock is large or has widgets under it.</p>
        </>
      )}

      <span id="lockscreen-look" className={GROUP_LABEL}>
        Look
      </span>
      <div role="group" aria-label="Style" className="flex flex-wrap gap-2">
        {(['dark', 'light'] as const).map((t) => (
          <button key={t} type="button" aria-pressed={theme === t} className={optionClass(theme === t)} onClick={() => setTheme(t)}>
            {t === 'dark' ? 'Stage' : 'Daylight'}
          </button>
        ))}
      </div>
      {!isPickMode && (
        <div className="flex items-center justify-between gap-3 text-sm text-text-secondary">
          <span id="lockscreen-split">Split long days into 2 images</span>
          <Switch checked={!onePage} onChange={(on) => setOnePage(!on)} labelledBy="lockscreen-split" />
        </div>
      )}

      <label className="flex items-center gap-2 text-sm text-text-secondary">
        Phone size
        <Select
          value={presetId}
          onChange={(e) => setPresetId(e.target.value)}
          className="min-w-0 w-auto pl-2"
        >
          <option value="auto">{`This phone${deviceEstimated ? ' (estimated)' : ''} (${device.width} × ${device.height})`}</option>
          {LOCKSCREEN_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>{`${p.label} (${p.width} × ${p.height})`}</option>
          ))}
        </Select>
      </label>

      {isIos && <p className="text-xs text-text-muted">{HINT_IOS}</p>}
      {isAndroid && <p className="text-xs text-text-muted">{HINT_ANDROID}</p>}
      {!isIos && !isAndroid && (
        <>
          <p className="text-xs text-text-muted">{`iPhone: ${HINT_IOS}`}</p>
          <p className="text-xs text-text-muted">{`Android: ${HINT_ANDROID}`}</p>
        </>
      )}
      </div>
      <div className="order-1 min-w-0 space-y-4 md:order-2 md:sticky md:top-0 md:self-start">
      {/* Next to the preview and Save: nobody should save the wrong day unseen. */}
      {dayIndex !== null && (
        <label className="flex items-center gap-2 text-sm text-text-secondary">
          Day
          <Select
            value={dayIndex}
            onChange={(e) => {
              setDayChoice(e.target.value === 'all' ? 'all' : Number(e.target.value));
              setPageIndex(0);
            }}
            className="min-w-0 w-auto"
          >
            {Array.from({ length: dayCount }, (_, i) => (
              <option key={i} value={i} disabled={!dayHasSets.has(i)}>
                {dayLabel(i)}
              </option>
            ))}
            <option value="all">All days</option>
          </Select>
        </label>
      )}
      {model && pages.length > 0 ? (
        <>
          <div
            aria-hidden="true"
            className="mx-auto overflow-hidden rounded-lg border border-border pointer-events-none"
            style={{ width: previewW, height: model.height * scale }}
          >
            <div style={{ width: model.width, height: model.height, transform: `scale(${scale})`, transformOrigin: 'top left' }}>
              <LockscreenPoster model={model} page={pages[current]!} />
            </div>
          </div>
          {pages.length > 1 && (
            <div className="flex flex-wrap items-center justify-center gap-3 text-xs text-text-secondary">
              <Button variant="secondary" size="sm" type="button" disabled={current === 0} onClick={() => setPageIndex(current - 1)}>
                Previous
              </Button>
              <span>{`Image ${current + 1} of ${pages.length}`}</span>
              <Button variant="secondary" size="sm" type="button" disabled={current >= pages.length - 1} onClick={() => setPageIndex(current + 1)}>
                Next
              </Button>
            </div>
          )}
          {statusLine && <p className="text-center text-xs text-text-secondary">{statusLine}</p>}
          {drawn?.fitsWithoutMaybe && (
            <div className="flex justify-center">
              <button type="button" className={optionClass(false)} onClick={() => setPriorities(withoutMaybe)}>
                {`Fit on 1 image: hide ${maybeCount} Maybe ${maybeCount === 1 ? 'pick' : 'picks'}`}
              </button>
            </div>
          )}
          {/* Off-screen full-size copies: the capture nodes, one per page. The box has no height, because `fixed` is relative
              to the centred dialog and Firefox would let it scroll through the height of the copies. */}
          <div aria-hidden="true" style={{ position: 'fixed', left: -100000, top: 0, height: 0, overflow: 'hidden', pointerEvents: 'none' }}>
            {pages.map((p, i) => (
              <div key={i} ref={(el) => { captureRefs.current[i] = el; }}>
                <LockscreenPoster model={model} page={p} />
              </div>
            ))}
          </div>
          <div className="space-y-2">
            <WhatIsSaved shape="Lock screen" day={dayIndex === 'all' ? 'all days' : dayLabel(dayIndex!)} />
            <Button variant="primary" size="sm" type="button" fullWidth onClick={save} disabled={busy || crewWaiting || drawing}>
              {busy
                ? 'Making image…'
                : crewWaiting
                  ? "Loading your crew's picks…"
                  : pages.length === 1
                    ? 'Save image'
                    : `Save ${pages.length} images`}
            </Button>
          </div>
        </>
      ) : drawing ? null : (
        <div className="space-y-2 text-sm text-text-secondary">
          <p>
            {noPicksAtAll
              ? 'You have no picks yet.'
              : noTimesYet
                ? 'None of your picks have a set time yet, so there is nothing to draw.'
                : isPickMode
                  ? 'No picks on this day with these filters.'
                  : 'Nothing matches these options, so there is nothing to draw.'}
          </p>
          {isPickMode && (
            <Button variant="secondary" size="sm" type="button" onClick={() => setMode('full')}>
              Show full lineup
            </Button>
          )}
        </div>
      )}
      </div>
    </div>
  );
}
