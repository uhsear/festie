import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { selectMyPicks, useAuthStore, useCrewStore, useFestivalStore } from '@festie/shared/stores';
import { useCrewOverlapStatus } from '@festie/shared/hooks';
import { PRIORITY_LABEL } from '@festie/shared/constants';
import {
  LOCKSCREEN_PRESETS,
  buildLockscreenModel,
  defaultScheduleImageDay,
  formatTimeCompact,
  setMinuteRange,
} from '@festie/shared/utils';
import type { LockscreenCanvas, LockscreenMode, LockscreenStyle, LockscreenTheme } from '@festie/shared/utils';
import type { FestivalSet } from '@festie/shared/types';
import type { Priority } from '@festie/shared/types';
import Button from '../ui/Button';
import Switch from '../ui/Switch';
import LockscreenPoster from './LockscreenPoster';
import { captureAndShareImages } from '../../lib/shareImage';
import { useToast } from '../../lib/toastContext';

const PREVIEW_WIDTH = 220;
const HAS_TIME = /^\d{1,2}:\d{2}$/;
const FALLBACK_SIZE = { width: 1290, height: 2796 };
const PRIORITIES: Priority[] = ['must', 'want-to-see', 'maybe'];
const MODES: Array<{ value: LockscreenMode; label: string }> = [
  { value: 'picks', label: 'My picks' },
  { value: 'full', label: 'Full day' },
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
  lockStyle?: LockscreenStyle;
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
      lockStyle: o.lockStyle === 'standard' || o.lockStyle === 'poster' ? o.lockStyle : undefined,
      priorities: priorities.length ? priorities : undefined,
      clock: CLOCKS.some((c) => c.value === o.clock) ? (o.clock as Clock) : undefined,
      canvas: CANVASES.some((c) => c.value === o.canvas) ? (o.canvas as LockscreenCanvas) : undefined,
    };
  } catch (err) {
    console.warn('lock-screen: ignoring saved options', err);
    return {};
  }
}

/** "1 PM – 9 PM": first start to the latest end of the sets on one image. */
function spanLabel(pageSets: FestivalSet[]): string {
  if (!pageSets.length) return '';
  const short = (t: string) => formatTimeCompact(t);
  const endOf = (s: FestivalSet) => setMinuteRange(s)?.end ?? 0;
  const last = pageSets.reduce((a, b) => (endOf(b) > endOf(a) ? b : a));
  return `${short(pageSets[0]!.startTime)} – ${short(last.endTime || last.startTime)}`;
}

// Selected is a solid accent fill with dark ink: a pale tint on the card ground was barely visible.
export const optionClass = (active: boolean) =>
  `rounded-full border px-3 min-h-11 text-xs font-semibold cursor-pointer transition-colors ${
    active ? 'border-accent-aqua bg-accent-aqua text-[var(--text-on-light-accent)]' : 'border-border text-text-secondary'
  }`;

/** A group heading: 12px caps, so it reads as a label and not as body text. */
export const GROUP_LABEL = 'block text-xs font-semibold uppercase tracking-wide text-text-secondary';

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'festival';

/** The phone's own pixel size, or the generic 9:19.5 size when the screen is not a plausible portrait phone. */
function deviceSize(): { width: number; height: number } {
  const dpr = window.devicePixelRatio || 1;
  const width = Math.round(screen.width * dpr);
  const height = Math.round(screen.height * dpr);
  const ratio = height / width;
  return ratio >= 2 && ratio <= 21 / 9 ? { width, height } : FALLBACK_SIZE;
}

/** Lock-screen options: what to show, theme, phone size, a page preview, and saving every page. */
export default function LockscreenPanel({ initialMode, lead }: { initialMode: LockscreenMode; lead?: ReactNode }) {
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
  const [dayChoice, setDayChoice] = useState<number | 'all' | null>(null);
  const [theme, setTheme] = useState<LockscreenTheme>(saved.theme ?? 'dark');
  const [lockStyle, setLockStyle] = useState<LockscreenStyle>(saved.lockStyle ?? 'standard');
  const [clock, setClock] = useState<Clock>(saved.clock ?? 'normal');
  const [canvas, setCanvas] = useState<LockscreenCanvas>(saved.canvas ?? 'lockscreen');
  const [fromNow, setFromNow] = useState(false);
  const [savedAtMs, setSavedAtMs] = useState(() => Date.now());
  const [nowMs] = useState(() => Date.now());
  const [onePage, setOnePage] = useState(true);
  const [presetId, setPresetId] = useState('auto');
  const [pageIndex, setPageIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const captureRefs = useRef<Array<HTMLDivElement | null>>([]);

  const device = useMemo(deviceSize, []);

  useEffect(() => {
    try {
      localStorage.setItem(OPTIONS_KEY, JSON.stringify({ theme, lockStyle, priorities, clock, canvas }));
    } catch (err) {
      console.warn('lock-screen: could not save options', err);
    }
  }, [theme, lockStyle, priorities, clock, canvas]);
  const preset = LOCKSCREEN_PRESETS.find((p) => p.id === presetId);
  const size = preset ? { width: preset.width, height: preset.height } : device;
  const isPickMode = mode === 'picks' || mode === 'crew';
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

  const model = useMemo(
    () =>
      festival && dayIndex !== null
        ? buildLockscreenModel({
            festival,
            sets,
            stages,
            days,
            picks,
            dayIndex,
            mode,
            priorities,
            stageIds: mode === 'stages' ? stageIds : null,
            crewOverlap: mode === 'crew' ? crewOverlap : undefined,
            crewLoaded,
            selfUserId,
            theme,
            style: lockStyle,
            width: size.width,
            height: size.height,
            clock,
            canvas,
            fromMs: fromNow ? nowMs : undefined,
            timeZone: festival.timeZone,
            onePage,
            savedAt: new Date(savedAtMs),
          })
        : null,
    [festival, sets, stages, days, picks, dayIndex, mode, priorities, stageIds, crewOverlap, crewLoaded, selfUserId, theme, lockStyle, size.width, size.height, clock, canvas, fromNow, nowMs, onePage, savedAtMs],
  );

  // One click to fit a multi-image picks day on one image by leaving out Maybe picks.
  const withoutMaybe = priorities.filter((p) => p !== 'maybe');
  const maybeCount =
    festival && mode === 'picks' && dayIndex !== null && priorities.includes('maybe') && withoutMaybe.length
      ? sets.filter(
          (s) => picks?.[s.id] === 'maybe' && HAS_TIME.test(s.startTime ?? '') && (dayIndex === 'all' || (s.dayIndex ?? 0) === dayIndex),
        ).length
      : 0;
  const fitsWithoutMaybe = useMemo(
    () =>
      festival != null &&
      dayIndex !== null &&
      maybeCount > 0 &&
      (model?.pages.length ?? 0) >= 2 &&
      buildLockscreenModel({
        festival,
        sets,
        stages,
        days,
        picks,
        dayIndex,
        mode,
        priorities: priorities.filter((p) => p !== 'maybe'),
        theme,
        style: lockStyle,
        width: size.width,
        height: size.height,
        clock,
        canvas,
        fromMs: fromNow ? nowMs : undefined,
        timeZone: festival.timeZone,
        savedAt: new Date(savedAtMs),
      }).pages.length === 1,
    [festival, dayIndex, maybeCount, model, sets, stages, days, picks, mode, priorities, theme, lockStyle, size.width, size.height, clock, canvas, fromNow, nowMs, savedAtMs],
  );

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
    if (!model || pages.length === 0 || crewWaiting) return;
    setBusy(true);
    // Stamp the footer with the time of this save, then let React redraw the capture copies.
    setSavedAtMs(Date.now());
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const nodes = captureRefs.current.slice(0, pages.length).filter((n): n is HTMLDivElement => n !== null);
    try {
      const result = await captureAndShareImages(nodes, {
        width: model.width,
        height: model.height,
        filenames: pages.map((p, i) => `festie-${slug(festival.name)}-${slug(p.header.day)}-${mode}-${i + 1}of${pages.length}.png`),
        title: festival.name,
        backgroundColor: model.background.color,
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

  const scale = model ? PREVIEW_WIDTH / model.width : 1;
  const setById = new Map(sets.map((s) => [s.id, s]));
  const pageSets = (pages[current]?.setIds ?? []).map((id) => setById.get(id)).filter((s): s is FestivalSet => s != null);
  const timedPicks = isPickMode
    ? sets.filter((s) => picks?.[s.id] && HAS_TIME.test(s.startTime ?? '') && (dayIndex === 'all' || (s.dayIndex ?? 0) === dayIndex)).length
    : 0;
  const shownPicks = pages.reduce((n, p) => n + p.setIds.length, 0);
  const statusLine = [
    pages.length > 1 ? `Image ${current + 1} of ${pages.length}` : '',
    spanLabel(pageSets),
    isPickMode && shownPicks < timedPicks ? `Showing ${shownPicks} of ${timedPicks} picks` : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const deviceEstimated = !LOCKSCREEN_PRESETS.some((p) => p.width === device.width && p.height === device.height);
  const noPicksAtAll = isPickMode && !Object.keys(picks ?? {}).length;
  return (
    // Phones show the preview and Save first and the options below. From md up the options sit left and the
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
              Retry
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

      <label className="flex items-center gap-2 text-sm text-text-secondary">
        Day
        <select
          value={dayIndex ?? ''}
          onChange={(e) => {
            setDayChoice(e.target.value === 'all' ? 'all' : Number(e.target.value));
            setPageIndex(0);
          }}
          className="min-h-11 rounded-xl border border-border-input bg-bg-card px-2 text-sm text-text-primary"
        >
          {Array.from({ length: dayCount }, (_, i) => (
            <option key={i} value={i} disabled={!dayHasSets.has(i)}>
              {dayLabel(i)}
            </option>
          ))}
          <option value="all" disabled={dayHasSets.size === 0}>
            All days
          </option>
        </select>
      </label>

      {isPickMode && (
        <div className="flex items-center justify-between gap-3 text-sm text-text-secondary">
          <span id="lockscreen-from-now">Only sets still to come</span>
          <Switch checked={fromNow} onChange={setFromNow} labelledBy="lockscreen-from-now" />
        </div>
      )}

      <span id="lockscreen-canvas" className={GROUP_LABEL}>
        Made for
      </span>
      <div role="group" aria-labelledby="lockscreen-canvas" className="flex flex-wrap gap-2">
        {CANVASES.map((c) => (
          <button key={c.value} type="button" aria-pressed={canvas === c.value} className={optionClass(canvas === c.value)} onClick={() => setCanvas(c.value)}>
            {c.label}
          </button>
        ))}
      </div>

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
            {t === 'dark' ? 'Dark' : 'Daylight'}
          </button>
        ))}
      </div>
      {canvas === 'lockscreen' && (
        <div role="group" aria-label="Look" className="flex flex-wrap gap-2">
          {(['standard', 'poster'] as const).map((l) => (
            <button key={l} type="button" aria-pressed={lockStyle === l} className={optionClass(lockStyle === l)} onClick={() => setLockStyle(l)}>
              {l === 'standard' ? 'Plain' : 'Glow'}
            </button>
          ))}
        </div>
      )}
      {(mode === 'full' || mode === 'stages') && (
        <div className="flex items-center justify-between gap-3 text-sm text-text-secondary">
          <span id="lockscreen-split">Split long days into 2 images</span>
          <Switch checked={!onePage} onChange={(on) => setOnePage(!on)} labelledBy="lockscreen-split" />
        </div>
      )}

      <label className="flex items-center gap-2 text-sm text-text-secondary">
        Phone size
        <select
          value={presetId}
          onChange={(e) => setPresetId(e.target.value)}
          className="min-h-11 min-w-0 rounded-xl border border-border-input bg-bg-card px-2 text-sm text-text-primary"
        >
          <option value="auto">{`This phone${deviceEstimated ? ' (estimated)' : ''} (${device.width} × ${device.height})`}</option>
          {LOCKSCREEN_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>{`${p.label} (${p.width} × ${p.height})`}</option>
          ))}
        </select>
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
      <div className="order-1 space-y-4 md:order-2 md:sticky md:top-0 md:self-start">
      {model && pages.length > 0 ? (
        <>
          <div
            aria-hidden="true"
            className="mx-auto overflow-hidden rounded-lg border border-border pointer-events-none"
            style={{ width: PREVIEW_WIDTH, height: model.height * scale }}
          >
            <div style={{ width: model.width, height: model.height, transform: `scale(${scale})`, transformOrigin: 'top left' }}>
              <LockscreenPoster model={model} page={pages[current]!} />
            </div>
          </div>
          <div className="flex items-center justify-center gap-3 text-xs text-text-secondary">
            <Button variant="secondary" size="sm" type="button" disabled={current === 0} onClick={() => setPageIndex(current - 1)}>
              Previous
            </Button>
            <span>{pages.length > 1 ? `Image ${current + 1} of ${pages.length}` : ''}</span>
            <Button variant="secondary" size="sm" type="button" disabled={current >= pages.length - 1} onClick={() => setPageIndex(current + 1)}>
              Next
            </Button>
          </div>
          <p className="text-center text-xs text-text-secondary">{statusLine}</p>
          {fitsWithoutMaybe && (
            <div className="flex justify-center">
              <button type="button" className={optionClass(false)} onClick={() => setPriorities(withoutMaybe)}>
                {`Fit on 1 image: hide ${maybeCount} Maybe ${maybeCount === 1 ? 'pick' : 'picks'}`}
              </button>
            </div>
          )}
          {/* Off-screen full-size copies: the capture nodes, one per page. */}
          <div aria-hidden="true" style={{ position: 'fixed', left: -100000, top: 0, pointerEvents: 'none' }}>
            {pages.map((p, i) => (
              <div key={i} ref={(el) => { captureRefs.current[i] = el; }}>
                <LockscreenPoster model={model} page={p} />
              </div>
            ))}
          </div>
          <Button variant="primary" size="sm" type="button" fullWidth onClick={save} disabled={busy || crewWaiting}>
            {busy
              ? 'Making image…'
              : crewWaiting
                ? "Loading your crew's picks…"
                : pages.length === 1
                  ? 'Save image'
                  : `Save ${pages.length} images`}
          </Button>
        </>
      ) : (
        <div className="space-y-2 text-sm text-text-secondary">
          <p>
            {noPicksAtAll
              ? 'You have no picks yet.'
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
