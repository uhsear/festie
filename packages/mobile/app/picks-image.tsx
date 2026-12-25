import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Dimensions,
  Modal,
  PixelRatio,
  Platform,
  View,
  Text,
  ScrollView,
  useWindowDimensions,
  type HostInstance,
  type ScrollViewInstance,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { captureRef } from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import { Ionicons } from '@expo/vector-icons';
import { Stack, useLocalSearchParams } from 'expo-router';
import { initialWindowMetrics, useSafeAreaInsets } from 'react-native-safe-area-context';
import { selectMyPicks, useAuthStore, useCrewStore, useFestivalDataStore, useFestivalStore, useUIStore } from '@festie/shared/stores';
import { COPY, PRIORITY_LABEL } from '@festie/shared/constants';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';
import { fetchPrintableSchedule, mapErrorToUserMessage } from '@festie/shared/services';
import { useCrewOverlapStatus, useFestivalEnded } from '@festie/shared/hooks';
import {
  LOCKSCREEN_PRESETS,
  SCHEDULE_IMAGE_LAYOUT,
  buildLockscreenPictures,
  buildScheduleImageModel,
  defaultScheduleImageDay,
  formatDayChip,
  formatTime,
  logicalDayIndexAt,
  lockscreenHasSets,
  lockscreenSavedKey,
  lockscreenSizeFromScreen,
  lockscreenSnapshot,
  resolveFestivalTimeZone,
  setsSpanLabel,
  type LockscreenCanvas,
  type LockscreenMode,
  type LockscreenPicture,
  type LockscreenPictures,
  type ScheduleImageFormat,
} from '@festie/shared/utils';
import { onePoster, type PosterModel } from '@festie/shared/utils/dayPoster';
import type { FestivalSet, Priority } from '@festie/shared/types';
import { makeStyles, typeStyle, useLargeText, useTokens, MAX_FONT_SCALE } from '../hooks/useTokens';
import { useHaptics } from '../hooks/useHaptics';
import { useReduceMotion } from '../hooks/useReduceMotion';
import AppPressable from '../components/AppPressable';
import Button from '../components/Button';
import SegmentedControl from '../components/SegmentedControl';
import ScheduleImagePoster from '../components/ScheduleImagePoster';
import LockscreenPoster from '../components/LockscreenPoster';
import LockscreenOverlay, { type LockscreenClock } from '../components/LockscreenOverlay';
import AppSwitch from '../components/AppSwitch';

type Shape = 'lockscreen' | Exclude<ScheduleImageFormat, 'lockscreen'>;
type DayChoice = number | 'all';

const SHAPE_OPTIONS = [
  { value: 'lockscreen', label: 'Lock screen' },
  { value: 'story', label: 'Story' },
  { value: 'print', label: 'Print' },
] as const;

/** The mode 'stages' has no chip: it is Full lineup with one or more stages chosen in the row below it. */
const MODE_OPTIONS = [
  { value: 'picks', label: 'My picks' },
  { value: 'full', label: 'Full lineup' },
  { value: 'crew', label: 'Crew' },
] as const;

const THEME_OPTIONS = [
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
] as const;

const CLOCK_OPTIONS = [
  { value: 'normal', label: 'Normal' },
  { value: 'big', label: 'Big clock' },
  { value: 'widgets', label: 'Clock + widgets' },
] as const;

const PRIORITIES: Priority[] = ['must', 'want-to-see', 'maybe'];
const HHMM = /^\d{1,2}:\d{2}$/;
const IOS = Platform.OS === 'ios';
const OPTIONS_KEY = 'festie.lockscreen.options.v1';
const STALE_SCHEDULE_MS = 30 * 60 * 1000;
/** Height in points of the screen header and the Save bar, without the insets. */
const HEADER_AND_BAR_H = 132;
const CAPTURE_ERROR = "Couldn't make the image. Try again. If it keeps failing, choose a smaller phone size.";

const HELP_STEPS = IOS
  ? [
      'Open Photos. Your image is the newest photo.',
      'Tap Share, then Use as Wallpaper.',
      'Turn off Perspective Zoom if it is offered. Do not pinch. Tap Add, then Set as Lock Screen.',
    ]
  : [
      'Open Photos or Gallery. Your image is the newest one.',
      'Tap ⋮, then look for Set as wallpaper or Use as. Choose Lock screen.',
    ];
const HELP_MULTI = IOS
  ? 'You can add a second lock screen. Long-press the lock screen and tap +.'
  : 'Set image 1 now. Set image 2 later in the day.';
const LIVE_TIP = IOS
  ? 'During the festival, Festie also keeps what is on now and next live on your lock screen.'
  : 'During the festival, a Festie notification also shows what is on now and next.';
const NOTIFICATION_TIP = IOS
  ? 'If notifications cover it: Settings › Notifications › Display As › Count.'
  : 'Set lock-screen notifications to icons only.';

const isMode = (v: unknown): v is LockscreenMode => v === 'stages' || MODE_OPTIONS.some((o) => o.value === v);
const isClock = (v: unknown): v is LockscreenClock => CLOCK_OPTIONS.some((o) => o.value === v);

/** Look options restored from the last visit. Mode and phone size are never restored. */
interface SavedOptions {
  theme?: 'dark' | 'light';
  priorities?: Priority[];
  clock?: LockscreenClock;
  canvas?: LockscreenCanvas;
}

function parseSavedOptions(raw: string | null): SavedOptions {
  if (!raw) return {};
  try {
    const o = JSON.parse(raw) as Record<string, unknown>;
    const list = Array.isArray(o.priorities) ? (o.priorities as unknown[]) : [];
    const priorities = PRIORITIES.filter((p) => list.includes(p));
    // tallClock is the first version's switch; it maps to the big clock.
    const clock = isClock(o.clock) ? o.clock : o.tallClock === true ? 'big' : o.tallClock === false ? 'normal' : undefined;
    return {
      theme: o.theme === 'dark' || o.theme === 'light' ? o.theme : undefined,
      priorities: priorities.length ? priorities : undefined,
      clock,
      canvas: o.canvas === 'lockscreen' || o.canvas === 'poster' ? o.canvas : undefined,
    };
  } catch (err) {
    console.warn('picks image: ignoring bad saved options', err);
    return {};
  }
}

/** The real screen in device pixels, taken as portrait even when the phone is held sideways. */
function detectScreenSize() {
  const { width, height } = Dimensions.get('screen');
  return lockscreenSizeFromScreen(Math.min(width, height), Math.max(width, height), PixelRatio.get());
}

const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');

const clockTime = (ms: number) => formatTime(new Date(ms).toTimeString().slice(0, 5));

/** One result of the layout, kept until the next one is ready. */
interface Drawn {
  shape: Shape;
  lock: LockscreenPictures | null;
  story: PosterModel | null;
  /** Without its Maybe picks a split day fits on one image. */
  fitsWithoutMaybe: boolean;
}

const nextTwoFrames = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

/**
 * Save your picks or the lineup as an image: a lock-screen wallpaper sized to this
 * phone (one or more images), a 9:16 story or an A4 print. The layout comes from
 * the shared buildLockscreenPictures and onePoster; the poster is captured on the
 * device (no network) and handed to the share sheet one image at a time, starting
 * from the image on screen. A saved image is recorded so the Picks tab can say when
 * it goes out of date. Also offers the server's printable HTML page.
 */
export default function PicksImageScreen() {
  const largeText = useLargeText();
  const t = useTokens();
  const styles = useStyles();
  const haptics = useHaptics();
  const insets = useSafeAreaInsets();
  // A top bar zeroes the screen's top inset, but the full-size Modal still starts under the status bar.
  const modalTop = Math.max(insets.top, initialWindowMetrics?.insets.top ?? 0);
  const reduceMotion = useReduceMotion();
  const { width, height: windowH } = useWindowDimensions();
  const { mode: modeParam, day: dayParam } = useLocalSearchParams<{ mode?: string; day?: string }>();

  const festival = useFestivalDataStore((s) => s.currentFestival);
  const profile = useFestivalDataStore((s) => s.currentProfile);
  const sets = useFestivalDataStore((s) => s.sets);
  const stages = useFestivalDataStore((s) => s.stages);
  const days = useFestivalDataStore((s) => s.days);
  const fetchedAt = useFestivalDataStore((s) => s._festivalCachedAt);
  const selectedDay = useFestivalStore((s) => s.selectedDay);
  const activeCrew = useCrewStore((s) => s.activeCrew);
  const crewOverlap = useCrewStore((s) => s.crewOverlap);
  const selfUserId = useAuthStore((s) => s.user?.id);
  // The display name, for "Maya's picks". Never the login name: an image travels further than the crew.
  const owner = useAuthStore((s) => s.user?.name);
  // A guest has no profile: the picks on this device draw the image just the same.
  const picks = useFestivalDataStore(selectMyPicks) ?? undefined;

  const [shape, setShape] = useState<Shape>('lockscreen');
  const [mode, setMode] = useState<LockscreenMode>(isMode(modeParam) ? modeParam : 'picks');
  const [stageIds, setStageIds] = useState<string[]>([]);
  // Look options in one object; `touched` stops a late restore from overwriting the user's tap.
  const [look, setLook] = useState<{
    priorities: Priority[];
    theme: 'dark' | 'light';
    clock: LockscreenClock;
    canvas: LockscreenCanvas;
    touched: boolean;
  }>({ priorities: PRIORITIES, theme: 'dark', clock: 'normal', canvas: 'lockscreen', touched: false });
  const { priorities, theme, clock, canvas: gridCanvas } = look;
  const ended = useFestivalEnded();
  const [fromNow, setFromNow] = useState(false);
  const [onePage, setOnePage] = useState(true);
  const [presetId, setPresetId] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [previewPage, setPreviewPage] = useState(0);
  const [fullSize, setFullSize] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [helpSeen, setHelpSeen] = useState(false);
  /** The share menu has been open once, for any shape: the line that explains it goes away. */
  const [savedOnce, setSavedOnce] = useState(false);
  /** What the capture copy draws: laid out when Save is tapped, never the preview, which can still show the last choice. */
  const [capture, setCapture] = useState<{ model: LockscreenPictures; page: LockscreenPicture } | { story: PosterModel } | null>(null);
  const [chosenDay, setChosenDay] = useState<DayChoice | null>(() => {
    const n = Number(dayParam);
    return dayParam != null && Number.isInteger(n) ? n : null;
  });
  const [saving, setSaving] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [nowMs] = useState(() => Date.now());
  const [hydrated, setHydrated] = useState(false);
  const posterRef = useRef<HostInstance>(null);
  const pagerRef = useRef<ScrollViewInstance>(null);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const copyMounted = useRef<(() => void) | null>(null);
  const stickyH = useRef(0);
  const bringHelpUp = useRef(false);

  useEffect(() => {
    let live = true;
    AsyncStorage.getItem(OPTIONS_KEY)
      .then((raw) => {
        if (!live) return;
        const o = parseSavedOptions(raw);
        setLook((cur) =>
          cur.touched
            ? cur
            : {
                ...cur,
                theme: o.theme ?? cur.theme,
                priorities: o.priorities ?? cur.priorities,
                clock: o.clock ?? cur.clock,
                canvas: o.canvas ?? cur.canvas,
              },
        );
      })
      .catch((err: unknown) => console.warn('picks image: could not read saved options', err))
      .finally(() => {
        if (live) setHydrated(true);
      });
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    AsyncStorage.setItem(OPTIONS_KEY, JSON.stringify({ theme, priorities, clock, canvas: gridCanvas })).catch((err: unknown) =>
      console.warn('picks image: could not save options', err),
    );
  }, [hydrated, theme, priorities, clock, gridCanvas]);

  const setPriorities = (priorities: Priority[]) => setLook((cur) => ({ ...cur, priorities, touched: true }));
  const setTheme = (theme: 'dark' | 'light') => setLook((cur) => ({ ...cur, theme, touched: true }));
  const setClock = (clock: LockscreenClock) => setLook((cur) => ({ ...cur, clock, touched: true }));
  const setCanvas = (canvas: LockscreenCanvas) => setLook((cur) => ({ ...cur, canvas, touched: true }));

  const format: Exclude<ScheduleImageFormat, 'lockscreen'> = shape === 'lockscreen' ? 'story' : shape;
  const lockscreen = shape === 'lockscreen';
  const needsPicks = mode === 'picks' || mode === 'crew';
  const lockMode: LockscreenMode = needsPicks ? (activeCrew ? mode : 'picks') : stageIds.length ? 'stages' : 'full';
  // Picks have the Story and the print page for sharing, so only the grids come without the clock gap.
  const canvas: LockscreenCanvas = needsPicks ? 'lockscreen' : gridCanvas;
  const crew = useCrewOverlapStatus(lockscreen && lockMode === 'crew', festival?.id);
  const crewLoaded = crew.status === 'ready';
  // Undefined outside crew mode, so news from the crew does not lay out the picture again.
  const overlap = lockMode === 'crew' ? crewOverlap : undefined;
  const timeZone = festival?.timeZone;
  const picksDay = defaultScheduleImageDay({ sets, picks, selectedDay, days, nowMs, timeZone });

  const screenSize = useMemo(() => detectScreenSize(), []);
  const preset = LOCKSCREEN_PRESETS.find((p) => p.id === presetId);
  const size = preset ?? screenSize;
  const sizeEstimated = !preset && !LOCKSCREEN_PRESETS.some((p) => p.width === size.width && p.height === size.height);

  const storyFor = useCallback(
    (day: number) =>
      onePoster(
        buildScheduleImageModel({
          festival: { name: festival?.name ?? 'Festie', b2bSeparator: festival?.b2bSeparator },
          sets,
          stages,
          days,
          picks,
          dayIndex: day,
          format,
          owner,
        }).poster,
      ),
    [festival?.name, festival?.b2bSeparator, sets, stages, days, picks, format, owner],
  );

  const lockInput = useCallback(
    (day: DayChoice, only?: Priority[]) => ({
      festival: { name: festival?.name ?? 'Festie', b2bSeparator: festival?.b2bSeparator },
      sets,
      stages,
      days,
      picks,
      dayIndex: day,
      mode: lockMode,
      priorities: only ?? priorities,
      stageIds: stageIds.length ? stageIds : null,
      crewOverlap: overlap,
      crewLoaded,
      selfUserId,
      theme,
      width: size.width,
      height: size.height,
      clock,
      canvas,
      fromMs: fromNow ? Date.now() : undefined,
      timeZone,
      onePage,
      savedAt: new Date(),
    }),
    [
      festival?.name,
      festival?.b2bSeparator,
      sets,
      stages,
      days,
      picks,
      lockMode,
      priorities,
      stageIds,
      overlap,
      crewLoaded,
      selfUserId,
      theme,
      size.width,
      size.height,
      clock,
      canvas,
      fromNow,
      timeZone,
      onePage,
    ],
  );
  const lockFor = useCallback((day: DayChoice, only?: Priority[]) => buildLockscreenPictures(lockInput(day, only)), [lockInput]);

  // Only the real current festival day reads "Today"; selectedDay is just the day last viewed.
  const todayIndex = logicalDayIndexAt(days, nowMs, resolveFestivalTimeZone(festival));

  const dayChips = useMemo(
    () =>
      days.map((day, i) => {
        const picked = sets.filter((s) => picks?.[s.id] && (s.dayIndex ?? 0) === i);
        return {
          index: i,
          label: formatDayChip(day).label,
          enabled:
            shape === 'lockscreen'
              ? lockscreenHasSets(lockInput(i))
              : defaultScheduleImageDay({ sets, picks, selectedDay: i }) === i,
          noTimes: picked.length > 0 && !picked.some((s) => HHMM.test(s.startTime ?? '')),
        };
      }),
    [days, shape, lockInput, sets, picks],
  );

  // A day chosen in another mode can be empty here; fall back the way web does.
  const chosen = typeof chosenDay === 'number' && !dayChips[chosenDay]?.enabled ? null : chosenDay;
  const lockDay: DayChoice = chosen ?? (needsPicks ? (picksDay ?? selectedDay) : selectedDay);
  const storyDay = (chosen === 'all' ? null : chosen) ?? picksDay;

  // One tap to fit a 2-image day on one image by leaving out Maybe picks.
  const withoutMaybe = useMemo(() => priorities.filter((p) => p !== 'maybe'), [priorities]);
  const maybeOnDay = sets.filter(
    (s) =>
      picks?.[s.id] === 'maybe' && HHMM.test(s.startTime ?? '') && (lockDay === 'all' || (s.dayIndex ?? 0) === lockDay),
  ).length;

  const draw = useCallback((): Drawn => {
    if (shape !== 'lockscreen') return { shape, lock: null, story: storyDay == null ? null : storyFor(storyDay), fitsWithoutMaybe: false };
    const lock = lockFor(lockDay);
    const canHideMaybe = lockMode === 'picks' && withoutMaybe.length > 0 && withoutMaybe.length < priorities.length && maybeOnDay > 0;
    return {
      shape,
      lock,
      story: null,
      fitsWithoutMaybe: canHideMaybe && lock.pages.length >= 2 && lockFor(lockDay, withoutMaybe).pages.length === 1,
    };
  }, [shape, storyDay, storyFor, lockFor, lockDay, lockMode, withoutMaybe, priorities, maybeOnDay]);
  // The layout can take longer than a tap may wait. So the first render shows the choices, with the last picture or
  // a spinner, and a second one draws the new picture. Nothing is drawn before the saved options are known.
  const drawNow = useDeferredValue(hydrated ? draw : null, null);
  const drawn = useMemo(() => drawNow?.() ?? null, [drawNow]);
  const lockModel = lockscreen && drawn?.lock && !drawn.lock.empty ? drawn.lock : null;
  const story = drawn?.shape === shape ? drawn.story : null;

  const pageCount = lockModel?.pages.length ?? 1;
  const visiblePage = Math.min(previewPage, pageCount - 1);
  // A changed picture goes back to image 1.
  const saveKey = JSON.stringify([shape, lockMode, lockDay, priorities, stageIds, theme, size, clock, canvas, fromNow, onePage]);
  const layout = shape === 'lockscreen' ? size : SCHEDULE_IMAGE_LAYOUT[format];
  // The preview stays on screen while the options scroll under it, between the header and the Save bar. The options
  // of the lock screen keep more than half of that room, and more again when large text makes them taller. Story and
  // Print have a row of days only, so their preview gets the larger part.
  const previewH = (windowH - modalTop - insets.bottom - HEADER_AND_BAR_H) * (largeText ? 0.34 : lockscreen ? 0.42 : 0.58);
  const previewW = Math.min(width - 32, (previewH * layout.width) / layout.height);
  const scale = previewW / layout.width;
  // Known before the picture is drawn, so the screen does not jump when it arrives.
  const ready = useMemo(
    () => (shape === 'lockscreen' ? lockscreenHasSets(lockInput(lockDay)) : storyDay != null),
    [shape, lockInput, lockDay, storyDay],
  );
  const dayValue: DayChoice | null = shape === 'lockscreen' ? lockDay : storyDay;
  const crewWaiting = shape === 'lockscreen' && lockMode === 'crew' && crew.status === 'loading';

  const [pagedKey, setPagedKey] = useState(saveKey);
  if (pagedKey !== saveKey) {
    setPagedKey(saveKey);
    setPreviewPage(0);
  }
  useEffect(() => {
    pagerRef.current?.scrollTo({ x: 0, animated: false });
  }, [saveKey]);

  const showError = useCallback(
    (message: string) => {
      haptics.warning();
      useUIStore.getState().showToast(message, { kind: 'error' });
    },
    [haptics],
  );

  /** Remembers what the image showed per day, so the Picks tab can say when it goes out of date. */
  const recordSaved = useCallback(
    (saved: LockscreenPictures) => {
      if (!festival) return;
      const byDay = new Map<number, string[]>();
      for (const p of saved.pages) byDay.set(p.dayIndex, [...(byDay.get(p.dayIndex) ?? []), ...p.setIds]);
      const savedAt = Date.now();
      const rows = Object.fromEntries(
        [...byDay].map(([dayIndex, setIds]) => [
          lockscreenSavedKey(festival.id, dayIndex),
          JSON.stringify(
            lockscreenSnapshot({ festivalId: festival.id, dayIndex, setIds, sets, b2bSeparator: festival.b2bSeparator, savedAt }),
          ),
        ]),
      );
      AsyncStorage.setMany(rows).catch((err: unknown) => console.warn('picks image: could not record the saved image', err));
    },
    [festival, sets],
  );

  useEffect(() => {
    if (capture) copyMounted.current?.();
  }, [capture]);

  const handleSave = useCallback(async () => {
    if (!ready || saving || crewWaiting) return;
    setSaving(true);
    const page = shape === 'lockscreen' ? visiblePage : 0;
    // The button shows "Making image…" before the layout holds the thread.
    await nextTwoFrames();
    try {
      // Rebuilt at tap time, so the image has the choices on screen and the footer's "Saved" time is when it was made.
      const fresh = shape === 'lockscreen' ? lockFor(lockDay) : null;
      const shown = fresh?.pages[Math.min(page, fresh.pages.length - 1)];
      const copy = fresh ? shown && { model: fresh, page: shown } : storyDay != null && { story: storyFor(storyDay) };
      if (!copy) throw new Error('there is nothing to draw');
      // The capture copy mounts only while saving. On a slow phone React can need more than two frames for it, and an
      // empty image would be saved. So wait until it is there, then two frames for the native layout.
      await new Promise<void>((resolve) => {
        copyMounted.current = resolve;
        setCapture(copy);
      });
      await nextTwoFrames();
      // iOS view-shot takes width/height in points and renders at the device scale,
      // so pixel sizes made a 3x canvas (8388 px tall) past the 8192 px limit.
      // Android takes pixels.
      const toUnits = IOS ? 1 / PixelRatio.get() : 1;
      const uri = await captureRef(posterRef, {
        format: 'png',
        quality: 1,
        width: layout.width * toUnits,
        height: layout.height * toUnits,
        result: 'tmpfile',
      });
      if (!(await Sharing.isAvailableAsync())) {
        showError(CAPTURE_ERROR);
        return;
      }
      await Sharing.shareAsync(uri, {
        mimeType: 'image/png',
        UTI: 'public.png',
        dialogTitle: shape === 'lockscreen' ? 'Save your lock-screen image' : 'Save your picks image',
      });
      setSavedOnce(true);
      // The sheet resolves the same way for save and cancel, so the copy never claims a save. The snapshot is
      // recorded anyway: a missed warning about moved times costs more than an extra one.
      if (fresh) {
        recordSaved(fresh);
        if (!helpSeen) {
          bringHelpUp.current = true;
          setShowHelp(true);
          setHelpSeen(true);
        }
        if (page + 1 < fresh.pages.length) {
          setPreviewPage(page + 1);
          pagerRef.current?.scrollTo({ x: (page + 1) * previewW, animated: !reduceMotion });
        }
      }
    } catch (err) {
      console.warn('picks image: capture failed', err);
      showError(CAPTURE_ERROR);
    } finally {
      setSaving(false);
      setCapture(null);
    }
  }, [
    ready,
    saving,
    crewWaiting,
    shape,
    visiblePage,
    lockFor,
    lockDay,
    storyFor,
    storyDay,
    helpSeen,
    previewW,
    layout.width,
    layout.height,
    recordSaved,
    showError,
    reduceMotion,
  ]);

  const handlePrintable = useCallback(async () => {
    if (!festival || !profile || printing) return;
    setPrinting(true);
    try {
      const html = await fetchPrintableSchedule(festival.id, profile.id);
      const file = new File(Paths.cache, `festie-${slug(festival.name)}-schedule.html`);
      file.create({ overwrite: true });
      file.write(html);
      await Sharing.shareAsync(file.uri, {
        mimeType: 'text/html',
        UTI: 'public.html',
        dialogTitle: COPY.picks.printable,
      });
    } catch (err) {
      showError(mapErrorToUserMessage(err, "Couldn't download the printable page. Try again."));
    } finally {
      setPrinting(false);
    }
  }, [festival, profile, printing, showError]);

  const togglePriority = (p: Priority) =>
    setPriorities(
      priorities.includes(p) ? (priorities.length > 1 ? priorities.filter((x) => x !== p) : priorities) : [...priorities, p],
    );
  const toggleStage = (id: string) =>
    setStageIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  const chip = (
    key: string,
    label: string,
    active: boolean,
    onPress: () => void,
    enabled = true,
    role: 'button' | 'radio' | 'checkbox' = 'button',
    hint?: string,
  ) => (
    <AppPressable
      key={key}
      style={[styles.chip, active && styles.chipActive, !enabled && styles.chipDisabled]}
      onPress={() => {
        haptics.select();
        onPress();
      }}
      disabled={!enabled}
      activeOpacity={0.8}
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={role === 'button' ? { selected: active, disabled: !enabled } : { checked: active, disabled: !enabled }}
    >
      <Text
        style={[styles.chipText, active && styles.chipTextActive]}
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        numberOfLines={1}
      >
        {label}
      </Text>
    </AppPressable>
  );

  const heading = (text: string) => (
    <Text style={styles.label} maxFontSizeMultiplier={MAX_FONT_SCALE} accessibilityRole="header">
      {text}
    </Text>
  );

  const switchRow = (text: string, value: boolean, onChange: (v: boolean) => void, helper?: string) => (
    <View>
      <View style={styles.switchRow}>
        <Text style={styles.switchLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {text}
        </Text>
        <AppSwitch value={value} onValueChange={onChange} accessibilityLabel={text} accessibilityState={{ checked: value }} />
      </View>
      {helper ? (
        <Text style={styles.hint} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {helper}
        </Text>
      ) : null}
    </View>
  );

  const linkButton = (label: string, onPress: () => void) => (
    <AppPressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={8}>
      <Text style={styles.link} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {label}
      </Text>
    </AppPressable>
  );

  const modeOptions = MODE_OPTIONS.filter((o) => o.value !== 'crew' || activeCrew);
  const setById = useMemo(() => new Map(sets.map((s) => [s.id, s])), [sets]);
  /** "Saturday, Nov 7", or the label alone when the day has no date. */
  const dayDate = (i: number) => {
    const day = days.find((d, n) => (d.dayIndex ?? n) === i);
    const { label, date } = day ? formatDayChip(day) : { label: `Day ${i + 1}`, date: '' };
    return [label, date].filter(Boolean).join(', ');
  };
  const pageSpan = (i: number) => {
    const ids = lockModel?.pages[i]?.setIds ?? [];
    return setsSpanLabel(ids.map((id) => setById.get(id)).filter((s): s is FestivalSet => s != null));
  };
  // Timed picks on this day (any priority) next to the ones drawn, so a remembered filter stays visible.
  const timedPicks = needsPicks
    ? sets.filter((s) => picks?.[s.id] && HHMM.test(s.startTime ?? '') && (lockDay === 'all' || (s.dayIndex ?? 0) === lockDay))
        .length
    : 0;
  // Picks with a TBA time are never drawn, so say how many the image leaves off. Story and Print draw picks only.
  const untimedDay = shape === 'lockscreen' ? lockDay : (storyDay ?? 'all');
  const untimedPicks =
    needsPicks || shape !== 'lockscreen'
      ? sets.filter((s) => picks?.[s.id] && !HHMM.test(s.startTime ?? '') && (untimedDay === 'all' || (s.dayIndex ?? 0) === untimedDay))
          .length
      : 0;
  const untimedText =
    untimedPicks > 0 ? `${untimedPicks} ${untimedPicks === 1 ? 'pick has' : 'picks have'} no set time yet and ${untimedPicks === 1 ? 'is' : 'are'} not drawn` : '';
  const shownPicks = lockModel?.pages.reduce((n, p) => n + p.setIds.length, 0) ?? 0;
  const statusLine = lockModel
    ? [
        // With all days, only the title in the small preview would tell which day this image is.
        lockDay === 'all' ? (lockModel.pages[visiblePage]?.day ?? '') : '',
        // One image says its own hours; of several, the line tells which hours this one has.
        ...(pageCount > 1 ? [`Image ${visiblePage + 1} of ${pageCount}`, pageSpan(visiblePage)] : []),
        needsPicks && shownPicks < timedPicks ? `Showing ${shownPicks} of ${timedPicks} picks` : '',
      ]
        .filter(Boolean)
        .join(' · ')
    : '';
  const timesAsOf = fetchedAt != null && nowMs - fetchedAt > STALE_SCHEDULE_MS ? `Times as of ${clockTime(fetchedAt)}` : '';

  const verb = IOS ? 'Save' : 'Share';
  const saveLabel = !lockscreen
    ? IOS
      ? 'Save to Photos…'
      : 'Share image…'
    : pageCount > 1
      ? `${verb} image ${visiblePage + 1} of ${pageCount}…`
      : IOS
        ? 'Save to Photos…'
        : 'Share image…';

  const drawsPicks = needsPicks || !lockscreen;
  const noPicksAtAll = drawsPicks && !Object.keys(picks ?? {}).length;
  const dayName = typeof lockDay === 'number' && days[lockDay] ? formatDayChip(days[lockDay]!).label : 'this day';
  // `picksDay` is null when no pick of any day has a time.
  const emptyText = noPicksAtAll
    ? 'You have no picks yet.'
    : drawsPicks && picksDay == null
      ? 'None of your picks have a set time yet, so there is nothing to draw.'
      : needsPicks
        ? `No picks on ${dayName} with these filters.`
        : 'Nothing matches these choices for this day, so there is nothing to draw.';

  const storyName = shape === 'print' ? 'Print page' : 'Story image';
  const expandButton = (
    <AppPressable style={styles.expand} onPress={() => setFullSize(true)} accessibilityRole="button" accessibilityLabel="See it full size">
      <Ionicons name="expand-outline" size={t.iconSize.md} color={t.colors.accent.aqua} />
    </AppPressable>
  );
  const previewBlock = ready ? (
    <View
      style={styles.previewBlock}
      onLayout={(e) => {
        stickyH.current = e.nativeEvent.layout.height;
      }}
    >
      {lockModel ? (
        <>
          <ScrollView
            ref={pagerRef}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            style={{ width: previewW, alignSelf: 'center' }}
            onMomentumScrollEnd={(e) => setPreviewPage(Math.round(e.nativeEvent.contentOffset.x / previewW))}
          >
            {lockModel.pages.map((page, i) => (
              <AppPressable
                key={i}
                activeOpacity={0.9}
                onPress={() => setFullSize(true)}
                accessibilityRole="button"
                accessibilityLabel={`Image ${i + 1} of ${pageCount}. Tap to see it full size.`}
                style={[styles.preview, { width: previewW, height: layout.height * scale }]}
              >
                <LockscreenPoster model={lockModel} page={page} pointScale={previewW / lockModel.width} />
                {canvas === 'lockscreen' ? <LockscreenOverlay width={previewW} height={layout.height * scale} clock={clock} date={dayDate(page.dayIndex)} /> : null}
              </AppPressable>
            ))}
          </ScrollView>
          {expandButton}
          {statusLine ? (
            <Text style={styles.hintCenter} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {statusLine}
            </Text>
          ) : null}
        </>
      ) : story ? (
        <>
          <AppPressable
            activeOpacity={0.9}
            onPress={() => setFullSize(true)}
            accessibilityRole="button"
            accessibilityLabel={`${storyName}. Tap to see it full size.`}
            style={[styles.preview, { width: previewW, height: layout.height * scale }]}
          >
            <ScheduleImagePoster model={story} pointScale={scale} />
          </AppPressable>
          {expandButton}
        </>
      ) : (
        <View
          style={[styles.preview, styles.drawing, { width: previewW, height: layout.height * scale }]}
          accessible
          accessibilityLabel="Making the preview"
        >
          <ActivityIndicator color={t.colors.accent.aqua} />
        </View>
      )}
    </View>
  ) : null;

  return (
    <View style={styles.container}>
      <ScrollView
        ref={scrollRef}
        style={styles.container}
        contentContainerStyle={styles.content}
        stickyHeaderIndices={previewBlock ? [2] : undefined}
      >
        <Stack.Screen options={{ title: COPY.picks.saveImage, headerShown: true }} />
        <SegmentedControl options={SHAPE_OPTIONS} value={shape} onChange={setShape} accessibilityLabel="Format" showHeading={false} />
        {previewBlock ?? <View />}

        {lockscreen && ready ? (
          <Text style={styles.hintCenter} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {canvas === 'lockscreen'
              ? 'Preview only. The clock and buttons are not in your saved image.'
              : 'Tap it to see it full size.'}
          </Text>
        ) : null}

        {!lockscreen && ready && untimedText ? (
          <Text style={styles.hintCenter} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {untimedText}
          </Text>
        ) : null}

        {ready ? null : (
          <View style={styles.notice}>
            <Text style={styles.body} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {emptyText}
            </Text>
            {lockscreen && needsPicks ? linkButton('Show full lineup', () => setMode('full')) : null}
          </View>
        )}

        {/* First, so the days stand above the Save bar on every phone: nobody should save the wrong day unseen. */}
        {ready || lockscreen ? (
          <>
            {heading('Day')}
            <View accessibilityRole="radiogroup">
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
              {dayChips.map((c) =>
                chip(
                  String(c.index),
                  `${c.index === todayIndex ? `${c.label} · Today` : c.label}${c.enabled ? '' : !needsPicks ? ' (nothing to show)' : c.noTimes ? ' (no set times yet)' : ' (no picks)'}`,
                  c.index === dayValue,
                  () => setChosenDay(c.index),
                  c.enabled,
                  'radio',
                ),
              )}
              {lockscreen ? chip('all', 'All days', dayValue === 'all', () => setChosenDay('all'), true, 'radio') : null}
            </ScrollView>
            </View>
          </>
        ) : null}

        {lockscreen ? (
          <>
            {heading('What to include')}
            <View accessibilityRole="radiogroup">
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
              {modeOptions.map((o) => chip(o.value, o.label, (needsPicks ? lockMode : 'full') === o.value, () => setMode(o.value), true, 'radio'))}
            </ScrollView>
            </View>
            {needsPicks ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                {PRIORITIES.map((p) => chip(
                    p,
                    PRIORITY_LABEL[p],
                    priorities.includes(p),
                    () => togglePriority(p),
                    true,
                    'checkbox',
                    priorities.length === 1 && priorities.includes(p) ? 'At least one priority stays on.' : undefined,
                  ),
                )}
              </ScrollView>
            ) : null}
            {!needsPicks ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                {chip('all-stages', 'All stages', stageIds.length === 0, () => setStageIds([]), true, 'checkbox')}
                {stages.map((st) =>
                  chip(st.id, st.name, stageIds.includes(st.id), () => {
                    toggleStage(st.id);
                    if (lockMode === 'full') AccessibilityInfo.announceForAccessibility('Showing stages');
                  }, true, 'checkbox'),
                )}
              </ScrollView>
            ) : null}
            {lockMode === 'crew' && crew.status === 'error' ? (
              <View style={styles.notice}>
                <Text style={styles.body} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  {"Couldn't load your crew's picks. Check your connection."}
                </Text>
                <View style={styles.sizeRow}>
                  {linkButton(RETRY_LABEL, crew.retry)}
                  {linkButton('Save without crew', () => setMode('picks'))}
                </View>
              </View>
            ) : null}
          </>
        ) : null}

        {/* Below the choices: it comes and goes with the picture, and must not push them off the first screen. */}
        {lockModel && drawn?.fitsWithoutMaybe ? (
          <View style={styles.chipCenter}>
            {chip('fit', `Fit on 1 image: hide ${maybeOnDay} Maybe ${maybeOnDay === 1 ? 'pick' : 'picks'}`, false, () =>
              setPriorities(withoutMaybe),
            )}
          </View>
        ) : null}

        {lockscreen && ready ? (
          showHelp ? (
            <View
              style={styles.card}
              accessibilityRole="summary"
              onLayout={(e) => {
                // Opened by the first save: it is below the choices, so bring it up under the preview.
                if (!bringHelpUp.current) return;
                bringHelpUp.current = false;
                scrollRef.current?.scrollTo({ y: e.nativeEvent.layout.y - stickyH.current - t.spacing[3], animated: !reduceMotion });
              }}
            >
              <View style={styles.sizeRow}>
                <Text style={styles.label} maxFontSizeMultiplier={MAX_FONT_SCALE} accessibilityRole="header">
                  Set it as your wallpaper
                </Text>
                {linkButton('Close', () => setShowHelp(false))}
              </View>
              {HELP_STEPS.map((step, i) => (
                <Text key={step} style={styles.body} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  {`${i + 1}. ${step}`}
                </Text>
              ))}
              {pageCount > 1 ? (
                <Text style={styles.body} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  {HELP_MULTI}
                </Text>
              ) : null}
              <Text style={styles.hint} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {NOTIFICATION_TIP}
              </Text>
              <Text style={styles.hint} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                You only need to redo this if set times change. Festie tells you on the Picks tab.
              </Text>
              <Text style={styles.hint} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {LIVE_TIP}
              </Text>
            </View>
          ) : (
            linkButton('How to set it as wallpaper', () => setShowHelp(true))
          )
        ) : null}

        {shape === 'print' && profile ? (
          <>
            <Button
              label={COPY.picks.printable}
              variant="secondary"
              onPress={() => void handlePrintable()}
              loading={printing}
              disabled={!festival}
              maxFontSizeMultiplier={MAX_FONT_SCALE}
            />
            <Text style={styles.hint} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              A web page with your picks and your crew's schedules, ready to print.
            </Text>
          </>
        ) : null}

        {lockscreen ? (
          <AppPressable
            onPress={() => setMoreOpen((v) => !v)}
            accessibilityRole="button"
            accessibilityState={{ expanded: moreOpen }}
            accessibilityLabel="More options"
            style={styles.moreRow}
          >
            <Text style={styles.label} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              More options
            </Text>
            <Ionicons name={moreOpen ? 'chevron-up' : 'chevron-down'} size={t.iconSize.action} color={t.colors.accent.aqua} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
          </AppPressable>
        ) : null}

        {lockscreen && moreOpen ? (
          <>
            {needsPicks && !ended
              ? switchRow('Only sets still to come', fromNow, setFromNow, 'Leaves out sets that have already ended.')
              : null}
            {canvas === 'lockscreen' ? (
              <>
                {heading('Clock on your lock screen')}
                <SegmentedControl options={CLOCK_OPTIONS} value={clock} onChange={setClock} accessibilityLabel="Clock on your lock screen" showHeading={false} />
                <Text style={styles.hint} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  Pick Big clock or Clock + widgets if your clock is large or has widgets under it.
                </Text>
              </>
            ) : null}
            {needsPicks
              ? null
              : switchRow('Leave room for the clock', canvas === 'lockscreen', (v) => setCanvas(v ? 'lockscreen' : 'poster'))}
            {heading('Colours')}
            <SegmentedControl options={THEME_OPTIONS} value={theme} onChange={setTheme} accessibilityLabel="Colours" showHeading={false} />
            {needsPicks ? null : switchRow('Split long days into 2 images', !onePage, (v) => setOnePage(!v))}
            {heading('Phone size')}
            <Text style={styles.body} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {preset ? preset.label : `This phone${sizeEstimated ? ' (estimated)' : ''}`}
            </Text>
            <View accessibilityRole="radiogroup">
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                {chip('auto', 'This phone', presetId == null, () => setPresetId(null), true, 'radio')}
                {LOCKSCREEN_PRESETS.map((p) => chip(p.id, p.label, presetId === p.id, () => setPresetId(p.id), true, 'radio'))}
              </ScrollView>
            </View>
          </>
        ) : null}

        {saving && ready ? (
          <View style={styles.offscreen} pointerEvents="none">
            <View ref={posterRef} collapsable={false}>
              {!capture ? null : 'story' in capture ? (
                <ScheduleImagePoster model={capture.story} pointScale={1 / PixelRatio.get()} />
              ) : (
                <LockscreenPoster model={capture.model} page={capture.page} pointScale={1 / PixelRatio.get()} />
              )}
            </View>
          </View>
        ) : null}
      </ScrollView>

      {/* Outside the scroll view, so Save stays in reach however far the choices are scrolled. */}
      {ready ? (
        <View style={[styles.saveBar, { paddingBottom: Math.max(t.spacing[3], insets.bottom) }]}>
          <Button
            label={saveLabel}
            onPress={() => void handleSave()}
            loading={saving || crewWaiting}
            loadingLabel={saving ? 'Making image…' : "Loading your crew's picks…"}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
          />
          {!savedOnce || timesAsOf ? (
            <Text style={styles.hintCenter} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {[!savedOnce && (IOS ? 'Then tap Save Image in the share menu.' : 'Then pick Photos or Files to keep it.'), timesAsOf].filter(Boolean).join(' ')}
            </Text>
          ) : null}
        </View>
      ) : null}

      {fullSize && (lockModel || story) ? (
        <Modal visible animationType="fade" onRequestClose={() => setFullSize(false)} supportedOrientations={['portrait']}>
          <View style={styles.fullRoot}>
            {lockModel ? (
              <ScrollView
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                contentOffset={{ x: visiblePage * width, y: 0 }}
                onMomentumScrollEnd={(e) => setPreviewPage(Math.round(e.nativeEvent.contentOffset.x / width))}
              >
                {lockModel.pages.map((page, i) => (
                  <ScrollView
                    key={i}
                    style={{ width }}
                    contentContainerStyle={{ paddingTop: modalTop }}
                    accessible
                    accessibilityLabel={`Image ${i + 1} of ${pageCount}`}
                  >
                    <View style={{ width, height: (layout.height * width) / layout.width, overflow: 'hidden' }}>
                      <LockscreenPoster model={lockModel} page={page} pointScale={width / lockModel.width} />
                    </View>
                  </ScrollView>
                ))}
              </ScrollView>
            ) : story ? (
              // Under the Close button: these pictures have no empty clock area for it to stand in.
              <ScrollView contentContainerStyle={{ paddingTop: modalTop + 60 }} accessible accessibilityLabel={storyName}>
                <ScheduleImagePoster model={story} pointScale={width / story.width} />
              </ScrollView>
            ) : null}
            {pageCount > 1 ? (
              <Text
                style={[styles.pageCaption, { top: modalTop + 16 }]}
                accessibilityLiveRegion="polite"
                maxFontSizeMultiplier={MAX_FONT_SCALE}
              >
                {`Image ${visiblePage + 1} of ${pageCount}`}
              </Text>
            ) : null}
            <AppPressable
              style={[styles.closeButton, { top: modalTop + 8 }]}
              onPress={() => setFullSize(false)}
              accessibilityRole="button"
              accessibilityLabel="Close full-size preview"
            >
              <Text style={styles.closeText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Close
              </Text>
            </AppPressable>
          </View>
        </Modal>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  container: { flex: 1, backgroundColor: t.colors.bg.primary },
  content: { padding: t.spacing[4], gap: t.spacing[3], paddingBottom: t.spacing[8] },
  body: { ...typeStyle('body'), color: t.colors.text.secondary },
  label: { ...typeStyle('label'), color: t.colors.text.primary },
  hint: { ...typeStyle('caption'), color: t.colors.text.secondary },
  hintCenter: { ...typeStyle('caption'), color: t.colors.text.secondary, textAlign: 'center' },
  link: { ...typeStyle('label'), color: t.colors.accent.aqua, minHeight: 44, textAlignVertical: 'center', paddingVertical: 10 },
  sizeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: t.spacing[2] },
  moreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: t.colors.border.default,
    marginTop: t.spacing[2],
    minHeight: t.minTarget,
  },
  saveBar: {
    gap: t.spacing[1],
    paddingHorizontal: t.spacing[4],
    paddingTop: t.spacing[3],
    borderTopWidth: 1,
    borderTopColor: t.colors.border.light,
    backgroundColor: t.colors.bg.secondary,
  },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
  switchLabel: { ...typeStyle('body'), color: t.colors.text.primary, flex: 1 },
  chipRow: { gap: t.spacing[2] },
  chipCenter: { alignItems: 'center' },
  chip: {
    minHeight: 44,
    paddingHorizontal: t.spacing[3],
    justifyContent: 'center',
    borderRadius: t.radii.pill,
    borderWidth: 1,
    borderColor: t.colors.border.light,
    backgroundColor: t.colors.bg.card,
  },
  chipActive: { borderColor: t.colors.accent.aqua, backgroundColor: t.colors.aquaAlpha[10] },
  chipDisabled: { opacity: 0.4 },
  chipText: { ...typeStyle('caption'), color: t.colors.text.secondary },
  chipTextActive: { ...typeStyle('caption', 700), color: t.colors.accent.aqua },
  notice: { gap: t.spacing[1] },
  card: {
    gap: t.spacing[2],
    padding: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.card,
  },
  previewBlock: { gap: t.spacing[1], paddingBottom: t.spacing[2], backgroundColor: t.colors.bg.primary },
  preview: {
    alignSelf: 'center',
    overflow: 'hidden',
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
  },
  drawing: { alignItems: 'center', justifyContent: 'center' },
  expand: {
    position: 'absolute',
    right: 0,
    top: 0,
    width: t.minTarget,
    height: t.minTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  offscreen: { position: 'absolute', left: -99999, top: 0 },
  fullRoot: { flex: 1, backgroundColor: t.colors.bg.primary },
  closeButton: {
    position: 'absolute',
    right: t.spacing[4],
    minHeight: 44,
    paddingHorizontal: t.spacing[4],
    justifyContent: 'center',
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.bg.secondary,
  },
  closeText: { ...typeStyle('label'), color: t.colors.text.primary },
  pageCaption: {
    ...typeStyle('label'),
    // Beside Close, over the clock area: at the bottom it covered the Festie name.
    position: 'absolute',
    left: t.spacing[4],
    color: t.colors.text.primary,
    backgroundColor: t.colors.bg.secondary,
    borderRadius: t.radii.pill,
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[1],
  },
}));
