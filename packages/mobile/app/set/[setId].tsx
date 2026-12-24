import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  View,
  Text,
  Linking,
  Alert,
  Share,
  AccessibilityInfo,
  Image,
  BackHandler,
  AppState,
  Platform,
} from 'react-native';
import Animated, {
  FadeIn,
  LayoutAnimationConfig,
  LinearTransition,
  useAnimatedReaction,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { Ionicons } from '@expo/vector-icons';
import { WebView } from 'react-native-webview';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCanGoBack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useFestivalDataStore, selectMyPicks, useAuthStore, useUIStore, useNotificationPrefsStore } from '@festie/shared/stores';
import {
  usePicks,
  useCanPick,
  usePickSync,
  usePickClear,
  useFestival,
  useSetCrew,
  useSetMove,
  useViewAs,
  useDebouncedNote,
  useSpotifyPreview,
  useFestivalReadOnly,
} from '@festie/shared/hooks';
import { ensureSetFestivalLoaded, mapErrorToUserMessage } from '@festie/shared/services';
import {
  formatSetTimeRange,
  formatSetWhen,
  reminderNoteSummary,
  primarySpotifyArtist,
  spotifyAttributionFor,
  getSetStatus,
  artistDisplayName,
  artistSubtitle,
  getSetLinks,
  artistLinkEntries,
  isSafeExternalUrl,
  clashingSets,
  hasSetStarted,
  buildSetUrl,
  setShareText,
  resolveFestivalTimeZone,
  REMINDER_LEAD_MINUTES,
  reminderDeliveryProblem,
  reminderLeadForSet,
  MAP_COPY,
  stageCoord,
  viewAsButtonLabel,
  VIEW_AS_LABEL,
  whoGoingEmptyLine,
  setDetailStageName,
  nativeSharePayload,
  whoGoingTitle,
  NOTE_MAX_LENGTH,
  classifySetLinkError,
  type SetLinkFailure,
  type ReminderPermission,
} from '@festie/shared/utils';
import { duration as motionDuration } from '@festie/shared/tokens';
import type { Priority } from '@festie/shared/types';
import { useTokens, useLargeText, typeScaleCap, MAX_FONT_SCALE } from '../../hooks/useTokens';
import { setReturnTo } from '../../lib/returnTo';
import { safeStageColor } from '../../lib/stageColor';
import { spotifySmallImage } from '../../lib/spotifyImage';
import { priorityColor } from '../../lib/priorityColor';
import { COPY, PRIORITY_SYMBOLS, GUEST_PROMPT_COPY, MODERATION_COPY, SET_SHEET_COPY, SPOTIFY_LINK_COPY, ARCHIVE_COPY, genreChipLabel } from '@festie/shared/constants';
import { PRIORITY_BUTTONS, priorityIconName } from '../../lib/prioritySymbol';
import { useListBottomInset } from '../../hooks/useListBottomInset';
import { ensureStageTextContrast } from '../../lib/stageTextContrast';
import { useHaptics } from '../../hooks/useHaptics';
import { useAnnounceIos } from '../../hooks/useAnnounce';
import { useNow } from '../../hooks/useNow';
import { PickPressable, usePickPop, useRepeatPress, useShownPick } from '../../hooks/usePickPop';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import Button from '../../components/Button';
import TextField from '../../components/TextField';
import SpotifyAttribution from '../../components/SpotifyAttribution';
import ArtistLinkPill from '../../components/ArtistLinkPill';
import EmptyState from '../../components/EmptyState';
import LoadErrorState from '../../components/LoadErrorState';
import LoadingState from '../../components/LoadingState';
import LiveBadge from '../../components/LiveBadge';
import RatingButtons from '../../components/RatingButtons';
import ClashPrompt from '../../components/ClashPrompt';
import ArtistSheetHost from '../../components/ArtistSheetHost';
import DisplayWords from '../../components/DisplayWords';
import AlsoPickedSection from '../../components/AlsoPickedSection';
import AlsoPlaysSection from '../../components/AlsoPlaysSection';
import SetContextSection from '../../components/SetContextSection';
import SetReportSheet from '../../components/SetReportSheet';
import Avatar from '../../components/Avatar';
import AppPressable from '../../components/AppPressable';
import { undoNotifier } from '../../lib/undoNotifier';
import { compassHref, stageMapHref } from '../../lib/dayOfRoutes';
import { PICK_FONT_SCALE, useStyles } from '../../components/set-detail/styles';
import NoteStatus from '../../components/set-detail/NoteStatus';
import CloseButton from '../../components/set-detail/CloseButton';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';

const REMINDER_ASK_DISMISSED_KEY = 'festie-reminder-ask-dismissed';

/** Soft ask before the first system permission prompt. The reminder is saved whatever the user picks. */
async function askNotificationPermission(artist: string): Promise<void> {
  try {
    const { status } = await Notifications.getPermissionsAsync();
    if (status !== 'undetermined') return;
    if (await AsyncStorage.getItem(REMINDER_ASK_DISMISSED_KEY)) return;
    const dismissAsk = () => void AsyncStorage.setItem(REMINDER_ASK_DISMISSED_KEY, '1');
    Alert.alert(
      `Get a heads-up before ${artist}?`,
      'Allow notifications so Festie can remind you before sets start, even when the app is closed.',
      [
        { text: 'Not now', style: 'cancel', onPress: dismissAsk },
        { text: 'Allow', onPress: () => void Notifications.requestPermissionsAsync() },
      ],
      // Back counts as "Not now", so the ask does not return on every save.
      { cancelable: true, onDismiss: dismissAsk },
    );
  } catch {
    // Best effort: the reminder is saved either way and the delivery line explains a missing permission.
  }
}

const WHO_COLLAPSED_ROWS = 5;

/** The artist name fades into the header over the last points before its row is off screen. */
const HEADER_FADE_PT = 12;

interface SheetPickButtonProps {
  value: Priority;
  active: boolean;
  isRepeat: (priority: Priority) => boolean;
  onPick: (priority: Priority | null) => void;
  accessibilityLabel: string;
  children: ReactNode;
}

/** One Must, Want or Maybe button under "Your pick". It never waits for the network. */
function SheetPickButton({ value, active, isRepeat, onPick, accessibilityLabel, children }: SheetPickButtonProps) {
  const styles = useStyles();
  const { play, style, press } = usePickPop(value, active);
  return (
    <PickPressable
      {...press}
      style={[styles.priorityButton, style]}
      onPress={() => {
        if (isRepeat(value)) return;
        play(!active);
        onPick(active ? null : value);
      }}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={accessibilityLabel}
    >
      {children}
    </PickPressable>
  );
}

/**
 * Non-color priority signal for the "Who's going" rows (F27). The dot already
 * carries the color; this adds the legible label + an icon so the tier survives
 * color-blindness and screen readers.
 */

/**
 * The mobile set-detail screen — an expo-router modal mirroring the web
 * DetailPanel. Looks the set up by id from the shared data store so it is
 * reload-safe (only the setId travels in the URL). Recomputes everything the
 * panel needs (pick, conflicts, crew, notes) from shared hooks/stores.
 */
export default function SetDetailScreen() {
  const t = useTokens();
  const largeText = useLargeText();
  const styles = useStyles();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  // Bottom padding that clears the home indicator (F11 — this stack/modal
  // surface MUST include the inset per the useListBottomInset contract).
  const bottomPad = useListBottomInset();
  // The form sheet sits below the status bar at both detents. With nothing under
  // it (a cold link) the router shows this route as a full-screen card, which must
  // clear the status bar itself. Keep the first value: a screen pushed on top flips it.
  // The hook, because router.canGoBack() is still stale during the first render.
  const canGoBack = useCanGoBack();
  const [openedAsCard] = useState(!canGoBack);
  const topInset = openedAsCard ? Math.max(t.spacing[3], insets.top) : t.spacing[3];
  const { setId, listen } = useLocalSearchParams<{ setId: string; listen?: string }>();

  // Safe dismiss: on a cold deep link there is no back stack, so router.back()
  // would strand the user on a blank screen. Fall back to the home tab.
  const dismiss = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)');
    }
  }, [router]);

  // Not-found and load-error states lead home: the user may have arrived from Picks, a crew message or a notification.
  const backToSchedule = useCallback(() => router.replace('/(tabs)'), [router]);

  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        dismiss();
        return true;
      });
      return () => subscription.remove();
    }, [dismiss]),
  );

  const sets = useFestivalDataStore((s) => s.sets);
  const currentFestival = useFestivalDataStore((s) => s.currentFestival);
  const nowMs = useNow(60_000);
  const selectFestival = useFestivalDataStore((s) => s.selectFestival);
  const joinFestival = useFestivalDataStore((s) => s.joinFestival);
  const currentProfile = useFestivalDataStore((s) => s.currentProfile);
  const myPicks = useFestivalDataStore(selectMyPicks);
  const days = useFestivalDataStore((s) => s.days);
  const stages = useFestivalDataStore((s) => s.stages);

  // An archived festival is read-only: a pick shows as a label, and controls with nothing to show are hidden.
  const readOnly = useFestivalReadOnly();
  const { getMyPick, savePick, getPickCount, saveReminder } = usePicks();
  const { getStageColor, getStageName } = useFestival();
  const viewAs = useViewAs();
  const haptics = useHaptics();

  const [joining, setJoining] = useState(false);
  const handleJoin = useCallback(() => {
    if (!currentFestival || joining) return;
    setJoining(true);
    joinFestival(currentFestival.id)
      .catch((err) => {
        useUIStore
          .getState()
          .showToast(mapErrorToUserMessage(err, SET_SHEET_COPY.join.failure), { kind: 'error' });
      })
      .finally(() => setJoining(false));
  }, [currentFestival, joining, joinFestival]);

  const set = useMemo(() => sets.find((x) => x.id === setId), [sets, setId]);
  const move = useSetMove(set ?? null);

  // Cold deep-link (festie.us/set/<id> or festie://set/<id>): the set isn't in
  // the store yet because its festival isn't loaded. Resolve which festival the
  // set belongs to, load it, and the set then appears. Runs once; on failure we
  // fall through to the "not found" state below.
  const [resolveFailure, setResolveFailure] = useState<SetLinkFailure | null>(null);
  const [fullArtistPhoto, setFullArtistPhoto] = useState<string | undefined>();
  const [resolveAttempt, setResolveAttempt] = useState(0);
  const resolveTried = useRef(false);
  useEffect(() => {
    if (set || resolveTried.current || !setId) return;
    resolveTried.current = true;
    (async () => {
      try {
        await ensureSetFestivalLoaded(setId, selectFestival);
        if (!useFestivalDataStore.getState().sets.some((x) => x.id === setId)) {
          setResolveFailure('gone');
        }
      } catch (err) {
        setResolveFailure(classifySetLinkError(err));
      }
    })();
  }, [set, setId, selectFestival, resolveAttempt]);

  const b2bSeparator = currentFestival?.b2bSeparator;

  // ---- Derived display data (only computed when the set exists). ----------
  const artistName = set ? artistDisplayName(set, b2bSeparator) : '';
  const artistPhoto = set?.artists?.find((a) => a.photo)?.photo;
  // Shown at 64 pt: ask for Spotify's 320 px variant, and retry the original once if it fails.
  const artistPhotoSrc = fullArtistPhoto === artistPhoto ? artistPhoto : spotifySmallImage(artistPhoto, 64);
  // Spotify photos and genres need the Spotify logo and a link back (Spotify Developer Policy II.4).
  const spotifyAttribution = set ? spotifyAttributionFor(set.artists) : null;

  // Share the public universal link to this set (mirrors web's /set/$setId
  // route). festie.us is the registered universal-link host (app.json) and the
  // festie:// scheme also resolves set/<id>, so the link deep-links into the app
  // when installed and falls back to the web page otherwise.
  const shareUrl = useMemo(() => (set ? buildSetUrl(set.id) : ''), [set]);
  // Narrow dep (currentFestival?.name, not the whole object) is deliberate so the
  // share handler only re-creates when the displayed name changes. React Compiler
  // is not enabled here, so keep the manual memo and suppress its readiness warning.
  // eslint-disable-next-line react-hooks/preserve-manual-memoization -- intentional narrower deps
  const handleShare = useCallback(async () => {
    if (!set) return;
    try {
      const text = setShareText(artistName, currentFestival?.name, set.startTime);
      await Share.share({ ...nativeSharePayload(text, shareUrl, Platform.OS === 'ios'), title: artistName });
    } catch {
      // User dismissed the share sheet — not an error worth surfacing.
    }
  }, [set, artistName, currentFestival?.name, shareUrl]);
  const subtitle = set ? artistSubtitle(set, b2bSeparator) : '';
  const stageName = setDetailStageName(set ? getStageName(set.stageId) : '');
  const coord = set ? stageCoord(stages, set.stageId) : null;
  const stageColor = safeStageColor(set ? getStageColor(set.stageId) : undefined, t.colors.text.muted);
  // F26: server stage colors carry no AA guarantee as TEXT. Move the hue's
  // luminance away from the background until the label reaches ~4.6:1 (lighter on
  // Stage, darker on Daylight). The pill FILL keeps the raw stageColor at 15%
  // alpha (decorative, not text).
  const stageTextColor = useMemo(
    () => ensureStageTextContrast(stageColor, t.colors.bg.primary),
    [stageColor, t.colors.bg.primary],
  );
  const timeZone = resolveFestivalTimeZone(currentFestival);
  const status = set ? getSetStatus(set, new Date(nowMs), days, timeZone) : null;
  // Live, soon, upcoming and ended all ride the badge beside the stage pill, so the line carries only the time.
  const whenLine = set ? formatSetWhen(set, days, null) : '';
  const timeRange = (set && formatSetTimeRange(set)) || COPY.tba.time;
  // Shown with no-break spaces, so a narrow line wraps between the date and the time, never inside the time.
  const unbrokenRange = timeRange.replaceAll(' ', '\u00A0');
  const badgeStatus =
    status?.status === 'live' || status?.status === 'soon' || status?.status === 'upcoming' || status?.status === 'past' ? status : null;
  const myPick = set ? getMyPick(set.id) : undefined;
  const mustSeeLead = useNotificationPrefsStore((s) => s.prefs.mustSeeReminderMinutes);
  const { minutes: myReminder, isDefault: reminderIsDefault } = reminderLeadForSet(
    set?.id ?? '',
    currentProfile?.reminders,
    myPicks as Record<string, Priority> | undefined,
    mustSeeLead,
  );

  const allGenres = useMemo(() => [...new Set((set?.artists || []).flatMap((a) => a.genres || []))], [set]);

  const artistLinks = useMemo(() => (set ? getSetLinks(set) : []), [set]);
  const isB2B = (set?.artists?.length ?? 0) > 1;

  // Conflicts: other picked sets whose times overlap this one (web parity). None to settle once the festival is archived.
  const conflicts = useMemo(() => (set && !readOnly ? clashingSets(sets, myPicks, set.id) : []), [sets, myPicks, set, readOnly]);

  // Crew / who's going.
  const { activeCrew, others, crewNotes } = useSetCrew(set ?? null);

  // Non-crew picks arrive only as an anonymous count, so the fallback shows the number without names.
  const othersTotal = set ? getPickCount(set.id) : 0;
  const whoTitle = whoGoingTitle({ inCrew: !!activeCrew, going: others.length, total: othersTotal, over: readOnly });
  const whoEmptyLine = whoGoingEmptyLine({
    going: others.length,
    notes: crewNotes.length,
    total: activeCrew ? 0 : othersTotal,
    over: readOnly,
  });

  // ---- Notes (debounced save; flushed on unmount so closing the sheet keeps the text). ----
  const personal = useDebouncedNote({
    festivalId: currentFestival?.id,
    profileId: currentProfile?.id,
    noteKey: set?.id ?? '',
    initialValue: currentProfile?.notes?.[set?.id ?? ''] || '',
    onError: () => haptics.warning(),
  });
  const crew = useDebouncedNote({
    festivalId: currentFestival?.id,
    profileId: currentProfile?.id,
    noteKey: 'crew:' + (set?.id ?? ''),
    initialValue: currentProfile?.notes?.['crew:' + (set?.id ?? '')] || '',
    onError: () => haptics.warning(),
  });

  const canRemind = !!set?.startTime && !(set && currentFestival && hasSetStarted(set, currentFestival, days));
  const reminderSummary = reminderNoteSummary(myReminder, !!personal.value, canRemind);
  // ---- Reminder delivery (OS permission + Account preference). ----
  // 'undetermined', and 'denied' while the OS can still ask, count as 'default' (not enabled yet).
  const [permission, setPermission] = useState<ReminderPermission>('granted');
  const setRemindersPref = useNotificationPrefsStore((s) => s.prefs.setReminders);
  const readPermission = useCallback(() => {
    Notifications.getPermissionsAsync()
      .then((p) =>
        setPermission(
          p.status === 'granted' ? 'granted' : p.status === 'denied' && !p.canAskAgain ? 'denied' : 'default',
        ),
      )
      .catch(() => {});
  }, []);
  useEffect(() => {
    const read = readPermission;
    read();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') read();
    });
    return () => sub.remove();
  }, [readPermission]);
  const turnOnNotifications = useCallback(() => {
    Notifications.requestPermissionsAsync()
      .catch(() => {})
      .finally(readPermission);
  }, [readPermission]);
  const deliveryProblem = reminderDeliveryProblem({
    hasReminder: myReminder != null,
    permission,
    setRemindersPref,
  });
  const { sync: pickSync, retry: retryPick } = usePickSync(set?.id ?? '');
  const [retryingPick, setRetryingPick] = useState(false);
  // retryPick never rejects: a second failure shows as the entry being `failed` again.
  const handleRetryPick = useCallback(async () => {
    setRetryingPick(true);
    try {
      await retryPick();
    } finally {
      setRetryingPick(false);
    }
    if (useFestivalDataStore.getState().pickSync[set?.id ?? '']?.state === 'failed') {
      haptics.warning();
      AccessibilityInfo.announceForAccessibility('Still not saved');
    }
  }, [retryPick, haptics, set?.id]);

  // ---- Spotify preview (shared hook; rendered inline via WebView). ----
  const { status: spotifyStatus, preview } = useSpotifyPreview(set?.id);
  const spotifyArtist = set ? primarySpotifyArtist(set) : null;
  const embedUrl = preview?.embedUrl;
  const [spotifyOpen, setSpotifyOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [report, setReport] = useState({ open: false, opens: 0 });
  const reduceMotion = useReduceMotion();
  // The artist row is the first thing in the scroll body, so past its own height the name is off screen.
  const artistRowHeight = useSharedValue(0);
  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((e) => {
    scrollY.value = e.contentOffset.y;
  });
  // 0 while the name is on screen, 1 once it has scrolled away.
  const nameInHeader = useDerivedValue(() =>
    artistRowHeight.value === 0
      ? 0
      : Math.min(1, Math.max(0, (scrollY.value - artistRowHeight.value) / HEADER_FADE_PT + 1)),
  );
  const dateLineStyle = useAnimatedStyle(() => ({ opacity: 1 - nameInHeader.value }));
  const artistLineStyle = useAnimatedStyle(() => ({
    opacity: nameInHeader.value,
    transform: [{ translateY: reduceMotion ? 0 : 6 * (1 - nameInHeader.value) }],
  }));
  // Only the spoken label needs React, so it hears of each crossing once.
  const [nameScrolledOff, setNameScrolledOff] = useState(false);
  useAnimatedReaction(
    () => nameInHeader.value === 1,
    (off, before) => {
      if (before !== null && off !== before) scheduleOnRN(setNameScrolledOff, off);
    },
  );
  const [showAllWho, setShowAllWho] = useState(false);
  // Opened from a card's Listen button: open the player once it is ready.
  const listenHandled = useRef(false);
  useEffect(() => {
    if (listen === '1' && spotifyStatus === 'ready' && !listenHandled.current) {
      listenHandled.current = true;
      setSpotifyOpen(true);
    }
  }, [listen, spotifyStatus]);

  // ---- Actions. ------------------------------------------------------------
  const clearPick = usePickClear(undoNotifier);
  const isRepeatPick = useRepeatPress();
  const { shownPick, showUntilSaved } = useShownPick(myPick);
  // No lock while a save runs: the store keeps the newest pick when saves overlap.
  const handlePriority = useCallback(
    (priority: Priority | null) => {
      if (!set || !currentFestival || readOnly) return;
      // F34: selection haptic, matching SetCardMobile's priority toggle and the
      // reminder chips below — the same gesture class should always buzz.
      haptics.select();
      // clearPick skips a pick that is not stored yet, so taking back a first pick mid-join is a save of null.
      if (priority === null && myPick) {
        clearPick(set.id, artistDisplayName(set, b2bSeparator));
        return;
      }
      const save = savePick(currentFestival.id, set.id, priority);
      showUntilSaved(priority, save);
      save.catch((err) => {
        haptics.warning();
        useUIStore
          .getState()
          .showToast(mapErrorToUserMessage(err, "Couldn't save your pick. Try again."), { kind: 'error' });
      });
    },
    [set, currentFestival, readOnly, myPick, savePick, showUntilSaved, haptics, clearPick, b2bSeparator],
  );

  // A failed reminder save also shows inline, beside the chip that failed.
  const [reminderFailed, setReminderFailed] = useState<{ minutes: number | null } | null>(null);
  const handleReminder = useCallback(
    (minutes: number | null) => {
      if (!set || !currentFestival || readOnly) return;
      haptics.select();
      setReminderFailed(null);
      if (minutes != null) void askNotificationPermission(artistName || 'this set');
      saveReminder(currentFestival.id, set.id, minutes).catch((err) => {
        haptics.warning();
        setReminderFailed({ minutes });
        useUIStore
          .getState()
          .showToast(mapErrorToUserMessage(err, "Couldn't save your reminder. Try again."), { kind: 'error' });
      });
    },
    [set, currentFestival, readOnly, saveReminder, haptics, artistName],
  );

  // iOS VoiceOver ignores accessibilityLiveRegion, so speak the reminder warnings that appear under the chips.
  // TalkBack reads the live region on those rows, so the announce is iOS-only.
  const reminderRowsOpen = noteOpen && canRemind;
  const deliveryMessage =
    !reminderRowsOpen || !deliveryProblem
      ? null
      : deliveryProblem === 'not-enabled'
        ? "Notifications are off, so this reminder can't reach you."
        : deliveryProblem === 'denied'
          ? "Notifications are off for Festie, so this reminder can't reach you."
          : deliveryProblem === 'pref-off'
            ? 'Set reminders are turned off in More.'
            : null;
  useAnnounceIos(deliveryMessage);
  useAnnounceIos(reminderFailed ? SET_SHEET_COPY.status.reminderNotSaved : null);

  // Clash-prompt clear — demote one side of a clash to null, with an undo
  // toast. The write is offline-queued, so resolving a clash works on dead signal.
  const handleClashClear = useCallback(
    (clearSetId: string, label: string) => {
      if (readOnly) return;
      clearPick(clearSetId, label);
    },
    [clearPick, readOnly],
  );

  const user = useAuthStore((s) => s.user);
  const canPick = useCanPick();
  const goToAuth = useCallback(
    (route: '/(auth)/register' | '/(auth)/login') => {
      if (set) setReturnTo(`/set/${set.id}`);
      router.push(route);
    },
    [set, router],
  );

  const openLink = useCallback((url: string) => {
    const failed = () => useUIStore.getState().showToast("Couldn't open that link.", { kind: 'error' });
    if (!isSafeExternalUrl(url)) {
      failed();
      return;
    }
    Linking.openURL(url).catch(failed);
  }, []);

  // ---- Reload-safe guard: the set isn't in the store (cold open / deep link).
  if (!set) {
    // Still resolving the deep link's festival — show a spinner, not "not found".
    // DC24: use the shared LoadingState component (indeterminate resolve = spinner
    // rule) instead of a raw ActivityIndicator so the deep-link path matches the
    // design system.
    if (!resolveFailure) {
      return (
        <View style={[styles.container, styles.loadingContainer]}>
          <CloseButton onPress={dismiss} style={[styles.floatingClose, { top: topInset }]} />
          <LoadingState label={SET_SHEET_COPY.opening} compact />
        </View>
      );
    }
    if (resolveFailure !== 'gone') {
      return (
        <View style={styles.container}>
          <CloseButton onPress={dismiss} style={[styles.floatingClose, { top: topInset }]} />
          <LoadErrorState
            title={SET_SHEET_COPY.setLink[resolveFailure].title}
            message={SET_SHEET_COPY.setLink[resolveFailure].message}
            illustration={resolveFailure === 'offline' ? 'offline' : 'loadError'}
            action={{
              label: SET_SHEET_COPY.setLink.retry,
              onPress: () => {
                resolveTried.current = false;
                setResolveFailure(null);
                setResolveAttempt((n) => n + 1);
              },
            }}
            secondaryAction={{ label: SET_SHEET_COPY.setLink.back, onPress: backToSchedule }}
          />
        </View>
      );
    }
    return (
      <View style={styles.container}>
        <CloseButton onPress={dismiss} style={[styles.floatingClose, { top: topInset }]} />
        <EmptyState
          illustration="notFound"
          title={SET_SHEET_COPY.setLink.gone.title}
          message={SET_SHEET_COPY.setLink.gone.message}
          action={{ label: SET_SHEET_COPY.setLink.back, onPress: backToSchedule }}
        />
      </View>
    );
  }

  // The server refuses ratings once the festival is archived.
  // An ended set leads with its rating; a live one rates after its pick and clash (web DetailPanel order).
  const ratingBlock =
    currentProfile && currentFestival && !readOnly && hasSetStarted(set, currentFestival, days) ? (
      <View style={styles.section}>
        <Text style={styles.sectionLabel} accessibilityRole="header">
          Rate this set
        </Text>
        <RatingButtons setId={set.id} festivalId={currentFestival.id} showCaption={false} showHeading={false} />
      </View>
    ) : null;
  const ended = status?.status === 'past';

  const showPick = canPick && (!readOnly || myPick);
  // The lower link would only repeat the one under the Spotify logo.
  const showSpotifyLink =
    spotifyStatus !== 'loading' && (spotifyStatus !== 'ready' || spotifyOpen) && spotifyAttribution?.href !== spotifyArtist?.url;
  // Music links first, as on the artist sheet. Listen owns this set's Spotify link.
  const linkGroups = artistLinks
    .map((entry) => ({
      name: entry.name,
      links: artistLinkEntries(entry.links).filter((link) => !(link.key === 'spotify' && link.url === spotifyArtist?.url)),
    }))
    .filter((group) => group.links.length > 0);
  // Built once: a read-only sheet shows it directly, a live one behind the reminder expander.
  const privateNote = (
    <>
      <Text style={styles.sectionLabel} accessibilityRole="header">
        Your note
      </Text>
      <TextField
        style={[styles.noteInput, readOnly && styles.noteInputLocked, { marginBottom: 0 }]}
        editable={!readOnly}
        maxLength={NOTE_MAX_LENGTH}
        value={personal.value}
        onChangeText={personal.setValue}
        placeholder='Private note, e.g. "meet at the rail"'
        multiline
        accessibilityLabel="Your note"
        accessibilityHint={readOnly ? ARCHIVE_COPY.readOnly : undefined}
      />
      <NoteStatus status={personal.status} onRetry={readOnly ? undefined : personal.retry} noteLabel="personal" />
    </>
  );

  return (
    <View style={styles.container} accessibilityViewIsModal testID="set-sheet">
      <ArtistSheetHost inSetSheet />
      {/* Faux drag handle removed — the native formSheet (SDK 56) renders a real
          grabber (sheetGrabberVisible). Stage, time, share and close sit in a
          fixed header, not floating over the content, so where and when stay on
          screen while the sheet scrolls. */}
      <View style={[styles.headerBar, { paddingTop: topInset }]}>
        <View style={styles.headerRow}>
          <View style={styles.headerBadges}>
            <View style={[styles.stagePill, { backgroundColor: stageColor + '25' }]}>
              <Text style={[styles.stageText, { color: stageTextColor }]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {stageName}
              </Text>
            </View>
            {badgeStatus ? (
              <LiveBadge status={badgeStatus.status} label={badgeStatus.label} />
            ) : null}
          </View>
          <View style={styles.headerButtons}>
            <AppPressable
              style={styles.headerButton}
              onPress={handleShare}
              borderless
              accessibilityRole="button"
              accessibilityLabel="Share set"
              hitSlop={8}
            >
              <Ionicons name="share-outline" size={t.iconSize.md} color={t.colors.text.secondary} />
            </AppPressable>
            <CloseButton onPress={dismiss} />
          </View>
        </View>
        {/* Its own line: beside the buttons a time would break in the middle. */}
        <View accessible accessibilityLabel={nameScrolledOff ? `${artistName}, ${whenLine}` : whenLine}>
          {/* Both lines stay laid out, one over the other, so the header keeps its height and the content never jumps. */}
          <Animated.Text style={[styles.time, dateLineStyle]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {whenLine.replace(timeRange, unbrokenRange)}
          </Animated.Text>
          <Animated.View style={[styles.scrolledLine, artistLineStyle]}>
            <Text style={[styles.time, styles.scrolledArtist]} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {artistName}
            </Text>
            <Text style={styles.time} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {`\u00A0·\u00A0${unbrokenRange}\u00A0`}
            </Text>
          </Animated.View>
        </View>
        {move ? (
          <Text style={styles.moved} accessibilityLabel={move.a11y} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {move.line}
          </Text>
        ) : null}
      </View>

      {/* F1/F15: keyboard avoidance for the note inputs.
          NO KeyboardAvoidingView here — behavior="padding" inside an iOS
          formSheet miscomputes the keyboard frame against the sheet's detent
          and collapses the content to zero height (the "blank sheet" bug).
          automaticallyAdjustKeyboardInsets (iOS) + the Android window-resize
          default cover the keyboard without it; interactive dismiss keeps the
          active input visible while typing. */}
      <Animated.ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: bottomPad }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        automaticallyAdjustKeyboardInsets
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={onScroll}
      >
        <View style={styles.intro}>
          {/* Artist header: small avatar beside the name keeps the pick buttons in the half-height detent. */}
          <View
            style={styles.artistRow}
            onLayout={(e) => {
              artistRowHeight.value = e.nativeEvent.layout.height;
            }}
          >
            {artistPhoto && !largeText ? (
              <Image
                source={{ uri: artistPhotoSrc }}
                style={styles.artistAvatar}
                resizeMode="cover"
                onError={() => artistPhotoSrc !== artistPhoto && setFullArtistPhoto(artistPhoto)}
                accessibilityIgnoresInvertColors
              />
            ) : null}
            <View style={styles.artistText}>
              <Text
                style={styles.artist}
                testID="set-sheet-artist"
                accessibilityRole="header"
                maxFontSizeMultiplier={typeScaleCap('display-lg')}
              >
                <DisplayWords text={artistName} fontSize={styles.artist.fontSize} />
              </Text>
              {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
            </View>
          </View>
          {spotifyAttribution ? <SpotifyAttribution href={spotifyAttribution.href} /> : null}
          {/* Only for something of the user's own that is locked; otherwise the Ended badge says enough. */}
          {readOnly && ((canPick && myPick) || personal.value) ? (
            <Text style={styles.statusText} accessibilityLiveRegion="polite">
              {SET_SHEET_COPY.readOnlyNote}
            </Text>
          ) : null}
        </View>
        {ended ? ratingBlock : null}
        {/* The clash belongs to the pick, so the two share one block. */}
        {showPick || conflicts.length > 0 ? (
          <View style={styles.pickGroup}>
            {/* Priority picker: guests pick on this device */}
            {showPick ? (
              <View style={styles.section}>
                <Text style={styles.sectionLabel} accessibilityRole="header">
                  Your pick
                </Text>
                <View style={styles.priorityRow}>
                  {PRIORITY_BUTTONS.map((option) => {
                    const active = shownPick === option.value;
                    const accent = priorityColor(t, option.value);
                    if (readOnly) {
                      return active ? (
                        <View key={option.value} style={styles.statusRow} accessible accessibilityLabel={option.label}>
                          <Ionicons name={option.icon} size={t.iconSize.sm} color={accent} />
                          <Text style={styles.pickLabel}>{option.label}</Text>
                        </View>
                      ) : null;
                    }
                    const pending = pickSync?.state === 'saving' || pickSync?.state === 'queued';
                    const isMust = option.value === 'must';
                    // Filled coral is reserved for SOS: an active must pick is a coral outline with a filled coral glyph.
                    const activeInk = isMust ? t.colors.text.primary : t.colors.text.onLightAccent;
                    return (
                      <SheetPickButton
                        key={option.value}
                        value={option.value}
                        active={active}
                        isRepeat={isRepeatPick}
                        onPick={handlePriority}
                        accessibilityLabel={
                          active && pending
                            ? `${option.label}, ${pickSync?.state === 'queued' ? 'waiting to sync' : 'saving'}`
                            : option.label
                        }
                      >
                        <Ionicons
                          name={active && pickSync?.state === 'queued' ? 'time-outline' : option.icon}
                          size={t.iconSize.sm}
                          color={active ? (isMust ? accent : t.colors.text.onLightAccent) : t.colors.text.muted}
                        />
                        <Text
                          style={[styles.priorityText, active && { color: activeInk }]}
                          maxFontSizeMultiplier={PICK_FONT_SCALE}
                          numberOfLines={1}
                          textBreakStrategy="simple"
                        >
                          {option.short + ' '}
                        </Text>
                      </SheetPickButton>
                    );
                  })}
                </View>
                {/* Fades in after a pick, but not while a sheet that already has one opens. */}
                <LayoutAnimationConfig skipEntering>
                  {myPick && !readOnly ? (
                    <Animated.View entering={reduceMotion ? undefined : FadeIn.duration(motionDuration.med)}>
                      <Button variant="ghost" size="sm" label="Remove pick" onPress={() => handlePriority(null)} />
                    </Animated.View>
                  ) : null}
                </LayoutAnimationConfig>
                {!readOnly && (pickSync?.state === 'failed' || retryingPick) ? (
                  <View style={styles.statusRow} accessibilityLiveRegion="polite">
                    <Text style={retryingPick ? styles.statusWarn : styles.statusFailed}>{retryingPick ? 'Saving…' : SET_SHEET_COPY.status.pickNotSaved}</Text>
                    <AppPressable
                      style={styles.statusAction}
                      onPress={handleRetryPick}
                      disabled={retryingPick}
                      accessibilityRole="button"
                      accessibilityLabel={`${RETRY_LABEL}: save your pick`}
                    >
                      <Text style={styles.statusActionText}>{SET_SHEET_COPY.status.retry}</Text>
                    </AppPressable>
                  </View>
                ) : null}
              </View>
            ) : null}
            {/* Single conflict card (DC3 Option A). ClashPrompt IS the merged
                  card — it names both acts and offers per-pair Keep/Switch actions
                  ("Keep {other}" clears the current pick = a Switch). The passive
                  "N scheduling conflicts" box that used to sit below was the
                  duplicate coral surface and has been removed. ClashPrompt also keeps a
                  quiet "Clashes with" line after "Keep both". */}
            {conflicts.length > 0 ? (
              <ClashPrompt
                currentSet={set}
                conflicts={conflicts}
                b2bSeparator={b2bSeparator}
                days={days}
                timeZone={timeZone}
                stages={stages}
                getPriority={getMyPick}
                onClear={handleClashClear}
                readOnly={readOnly}
              />
            ) : null}
          </View>
        ) : null}
        {/* All that follows the pick glides when "Remove pick" or a clash card appears. Not re-indented: it is most of the sheet. */}
        <Animated.View style={styles.belowPick} layout={reduceMotion ? undefined : LinearTransition.duration(motionDuration.med)}>
        {!ended ? ratingBlock : null}

        {coord ? (
          <View style={styles.stageActions}>
            <Button
              variant="secondary"
              size="sm"
              icon="map-outline"
              label={MAP_COPY.showStageOnMap}
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              onPress={() => router.navigate(stageMapHref(set.stageId))}
            />
            {readOnly ? null : (
              <Button
                variant="secondary"
                size="sm"
                icon="compass-outline"
                label={MAP_COPY.pointMeThere}
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                onPress={() => router.push(compassHref(stageName, coord))}
              />
            )}
          </View>
        ) : null}

        {/* Listen: one Spotify entry point. The links row skips this artist's Spotify link. */}
        {spotifyArtist && (spotifyStatus !== 'none' || showSpotifyLink) ? (
          <View style={styles.spotifySection}>
            {spotifyStatus === 'ready' || spotifyStatus === 'loading' ? (
              <AppPressable
                style={styles.spotifyButton}
                onPress={() => setSpotifyOpen((v) => !v)}
                disabled={spotifyStatus === 'loading'}
                accessibilityRole="button"
                accessibilityState={{
                  expanded: spotifyOpen,
                  disabled: spotifyStatus === 'loading',
                  busy: spotifyStatus === 'loading',
                }}
                accessibilityLabel={
                  spotifyStatus === 'loading'
                    ? 'Loading player'
                    : spotifyOpen
                      ? 'Hide player'
                      : `Listen to ${preview?.artistName ?? spotifyArtist.name}`
                }
              >
                <Ionicons name="musical-note" size={t.iconSize.sm} color={t.colors.accent.aqua} />
                <Text style={styles.spotifyText} numberOfLines={largeText ? undefined : 1}>
                  Listen
                  {preview?.trackName ? <Text style={styles.spotifyTrack}>{`  ${preview.trackName}`}</Text> : null}
                </Text>
                <Ionicons
                  name={spotifyOpen ? 'chevron-up' : 'chevron-down'}
                  size={t.iconSize.sm}
                  color={t.colors.text.secondary}
                />
              </AppPressable>
            ) : null}
            {spotifyStatus === 'offline' ? <Text style={styles.statusText}>Listening needs signal.</Text> : null}
            {spotifyOpen && spotifyStatus === 'ready' && embedUrl ? (
              <View style={[styles.spotifyEmbed, { height: preview?.embedType === 'track' ? 152 : 352 }]}>
                <WebView
                  source={{ uri: embedUrl }}
                  accessibilityLabel={`Spotify player for ${preview?.artistName ?? spotifyArtist.name}`}
                  style={styles.spotifyWebView}
                  allowsInlineMediaPlayback
                  mediaPlaybackRequiresUserAction={false}
                  originWhitelist={['https://open.spotify.com', 'https://*.spotify.com']}
                  onShouldStartLoadWithRequest={(req) => {
                    // Default-DENY: only the embed itself + in-frame Spotify
                    // resource loads stay in the WebView. User clicks (Spotify
                    // or not) open externally; any other origin is blocked so a
                    // hijacked iframe can't navigate the WebView off-Spotify.
                    if (req.url === embedUrl) return true;
                    let host = '';
                    try {
                      host = new URL(req.url).hostname;
                    } catch {
                      return false;
                    }
                    const isSpotify = /(^|\.)(spotify\.com|scdn\.co|spotifycdn\.com)$/.test(host);
                    if (req.navigationType === 'click') {
                      // Top-level user navigation → hand off to the OS.
                      openLink(req.url);
                      return false;
                    }
                    // Non-click (iframe/resource): allow only Spotify hosts.
                    return isSpotify;
                  }}
                />
              </View>
            ) : null}
            {showSpotifyLink ? (
              <View style={styles.spotifyLinkRow}>
                <ArtistLinkPill
                  label={SPOTIFY_LINK_COPY.open}
                  onPress={() => openLink(spotifyArtist.url)}
                  accessibilityLabel={SPOTIFY_LINK_COPY.a11y(spotifyArtist.name)}
                />
              </View>
            ) : null}
          </View>
        ) : null}

        {/* Who's going */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {whoTitle}
          </Text>
          {(showAllWho ? others : others.slice(0, WHO_COLLAPSED_ROWS)).map((o) => {
            // F27: the priority tier must not be color-only. The dot keeps the
            // color; a label + matching icon carry the same signal for
            // color-blind users, and the row exposes it to screen readers.
            const meta = { label: PRIORITY_SYMBOLS[o.priority].label, icon: priorityIconName(o.priority) };
            return (
              <View key={o.profileId} style={styles.crewRow}>
                <View
                  style={[styles.crewInfo, largeText && styles.crewInfoLarge]}
                  accessible
                  accessibilityLabel={`${o.name}, ${meta.label}`}
                >
                  <Avatar name={o.name} image={o.avatarUrl} size="xs" decorative />
                  <Text style={styles.crewName}>{o.name}</Text>
                  <Ionicons name={meta.icon} size={t.iconSize.xs} color={priorityColor(t, o.priority)} />
                  <Text style={[styles.crewPriority, { color: priorityColor(t, o.priority) }]} maxFontSizeMultiplier={MAX_FONT_SCALE}>{meta.label}</Text>
                </View>
                {activeCrew && viewAs.canView(o.profileId) ? (
                  <AppPressable
                    style={styles.viewAsButton}
                    onPress={() => {
                      viewAs.start(o.profileId);
                      router.navigate('/(tabs)');
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={viewAsButtonLabel(o.name)}
                  >
                    {/* The row already names the person; repeating a long name here left the row no room for it. */}
                    <Text style={styles.viewAsText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                      {VIEW_AS_LABEL}
                    </Text>
                  </AppPressable>
                ) : null}
              </View>
            );
          })}
          {others.length > WHO_COLLAPSED_ROWS ? (
            <Button
              variant="ghost"
              size="sm"
              label={showAllWho ? 'Show fewer' : `Show all ${others.length}`}
              onPress={() => setShowAllWho((v) => !v)}
            />
          ) : null}
          {whoEmptyLine ? <Text style={styles.statusText}>{whoEmptyLine}</Text> : null}
          {crewNotes.length > 0 ? (
            <Text style={styles.sectionLabel} accessibilityRole="header">
              {SET_SHEET_COPY.crewNotes}
            </Text>
          ) : null}
          {crewNotes.map((n) => (
            <View key={n.profileId} style={styles.crewNoteRow}>
              <Text style={styles.crewNoteName}>{n.name}</Text>
              <Text style={styles.crewNoteText}>{n.note}</Text>
            </View>
          ))}
        </View>

        {/* Crew note */}
        {currentProfile && (!readOnly || crew.value) ? (
          <View style={styles.section}>
            <Text style={styles.sectionLabel} accessibilityRole="header">
              Crew note (your crew sees this)
            </Text>
            <TextField
              style={[styles.noteInput, readOnly && styles.noteInputLocked, { marginBottom: 0 }]}
              editable={!readOnly}
              maxLength={NOTE_MAX_LENGTH}
              value={crew.value}
              onChangeText={crew.setValue}
              placeholder="Share a note with your crew…"
              multiline
              accessibilityLabel="Crew note"
              accessibilityHint={readOnly ? ARCHIVE_COPY.readOnly : undefined}
            />
            <NoteStatus status={crew.status} onRetry={readOnly ? undefined : crew.retry} noteLabel="crew" />
          </View>
        ) : null}

        {/* Reminder and note / guest sign-in prompt */}
        {user && currentProfile ? (
          readOnly ? (
            personal.value ? <View style={styles.section}>{privateNote}</View> : null
          ) : (
            <View style={styles.section}>
              <AppPressable
                style={styles.panelButton}
                onPress={() => setNoteOpen((v) => !v)}
                accessibilityRole="button"
                accessibilityState={{ expanded: noteOpen }}
                accessibilityLabel={canRemind ? `Reminder and note: ${reminderSummary}` : reminderSummary}
              >
                {/* An ended or untimed set offers only a note, and a bell would promise a reminder. */}
                <Ionicons
                  name={canRemind ? 'notifications-outline' : 'create-outline'}
                  size={t.iconSize.sm}
                  color={t.colors.accent.aqua}
                />
                <Text style={styles.spotifyText}>
                  {reminderSummary}
                </Text>
                <Ionicons name={noteOpen ? 'chevron-up' : 'chevron-down'} size={t.iconSize.sm} color={t.colors.text.secondary} />
              </AppPressable>
              {noteOpen ? (
                <>
                  {canRemind ? (
                    <>
                      <View style={styles.reminderRow}>
                        {REMINDER_LEAD_MINUTES.map((minutes) => {
                          const active = myReminder === minutes;
                          return (
                            <AppPressable
                              key={minutes}
                              style={[
                                styles.reminderChip,
                                readOnly && !active && styles.controlLocked,
                                active && {
                                  backgroundColor: t.colors.accent.aqua,
                                  borderColor: t.colors.accent.aqua,
                                },
                              ]}
                              onPress={() => handleReminder(active && !reminderIsDefault ? null : minutes)}
                              disabled={readOnly}
                              accessibilityRole="button"
                              accessibilityState={{ selected: active, disabled: readOnly }}
                              accessibilityLabel={SET_SHEET_COPY.reminder.chipA11y(minutes)}
                              accessibilityHint={
                                active
                                  ? reminderIsDefault
                                    ? SET_SHEET_COPY.reminder.keepHint
                                    : SET_SHEET_COPY.reminder.clearHint
                                  : undefined
                              }
                            >
                              {/* Always laid out, so the chip keeps its width when it turns active. */}
                              <Ionicons
                                name="checkmark"
                                size={t.iconSize.compact}
                                color={t.colors.text.onLightAccent}
                                style={{ opacity: active ? 1 : 0 }}
                                accessibilityElementsHidden
                                importantForAccessibility="no-hide-descendants"
                              />
                              <Text
                                style={[
                                  styles.priorityText,
                                  active && { color: t.colors.text.onLightAccent },
                                  readOnly && !active && styles.controlLockedText,
                                ]}
                                maxFontSizeMultiplier={MAX_FONT_SCALE}
                              >
                                {SET_SHEET_COPY.reminder.chipLabel(minutes)}
                              </Text>
                            </AppPressable>
                          );
                        })}
                      </View>
                      {reminderIsDefault ? (
                        <View style={styles.statusRow}>
                          <Text style={styles.statusText}>
                            Default for must-see picks. Pick another time to change it.
                          </Text>
                          <AppPressable
                            style={styles.statusAction}
                            onPress={() => router.push({ pathname: '/(tabs)/account', params: { section: 'notifications' } })}
                            accessibilityRole="button"
                          >
                            <Text style={styles.statusActionText}>Turn off in More</Text>
                          </AppPressable>
                        </View>
                      ) : null}
                      {reminderFailed ? (
                        <View style={styles.statusRow} accessibilityLiveRegion="polite">
                          <Text style={styles.statusFailed}>{SET_SHEET_COPY.status.reminderNotSaved}</Text>
                          <AppPressable
                            style={styles.statusAction}
                            onPress={() => handleReminder(reminderFailed.minutes)}
                            accessibilityRole="button"
                            accessibilityLabel={`${RETRY_LABEL}: save your reminder`}
                          >
                            <Text style={styles.statusActionText}>{SET_SHEET_COPY.status.retry}</Text>
                          </AppPressable>
                        </View>
                      ) : null}
                      {deliveryProblem === 'not-enabled' ? (
                        <View style={styles.statusRow} accessibilityLiveRegion="polite">
                          <Text style={styles.statusWarn}>{deliveryMessage}</Text>
                          <AppPressable
                            style={styles.statusAction}
                            onPress={turnOnNotifications}
                            accessibilityRole="button"
                          >
                            <Text style={styles.statusActionText}>Turn on</Text>
                          </AppPressable>
                        </View>
                      ) : null}
                      {deliveryProblem === 'denied' || deliveryProblem === 'pref-off' ? (
                        <View style={styles.statusRow} accessibilityLiveRegion="polite">
                          <Text style={styles.statusWarn}>{deliveryMessage}</Text>
                          <AppPressable
                            style={styles.statusAction}
                            onPress={() =>
                              deliveryProblem === 'denied' ? Linking.openSettings() : router.push({ pathname: '/(tabs)/account', params: { section: 'notifications' } })
                            }
                            accessibilityRole="button"
                          >
                            <Text style={styles.statusActionText}>
                              {deliveryProblem === 'denied' ? 'Open Settings' : 'Turn on in More'}
                            </Text>
                          </AppPressable>
                        </View>
                      ) : null}
                    </>
                  ) : null}
                  {privateNote}
                </>
              ) : null}
            </View>
          )
        ) : readOnly ? null : user ? (
          <View style={styles.joinBox}>
            <Text style={styles.joinCopy}>{GUEST_PROMPT_COPY.joinForNotes}</Text>
            <Button
              label={SET_SHEET_COPY.join.cta}
              loading={joining}
              loadingLabel={SET_SHEET_COPY.join.busy}
              onPress={handleJoin}
            />
          </View>
        ) : (
          <View style={styles.joinBox}>
            <Text style={styles.joinCopy}>{GUEST_PROMPT_COPY.setSheet}</Text>
            <Button label={GUEST_PROMPT_COPY.createAccount} onPress={() => goToAuth('/(auth)/register')} />
            <Button variant="ghost" label={GUEST_PROMPT_COPY.signIn} onPress={() => goToAuth('/(auth)/login')} />
          </View>
        )}

        <AlsoPlaysSection set={set} nowMs={nowMs} />
        <SetContextSection set={set} />
        <AlsoPickedSection setId={set.id} />

        {/* Genres */}
        {allGenres.length > 0 ? (
          <View style={styles.chipRow}>
            {allGenres.map((g) => (
              <View key={g} style={styles.chip}>
                <Text style={styles.chipText}>{genreChipLabel(g)}</Text>
              </View>
            ))}
          </View>
        ) : null}

        {/* Artist links */}
        {linkGroups.length > 0 ? (
          <View style={styles.section}>
            {linkGroups.map((group, i) => (
              <View key={`${group.name}-${i}`}>
                {isB2B ? <Text style={styles.sectionLabel}>{group.name}</Text> : null}
                <View style={styles.linkRow}>
                  {group.links.map((link) => (
                    <ArtistLinkPill
                      key={link.key}
                      label={link.label}
                      onPress={() => openLink(link.url)}
                      accessibilityLabel={`Open ${group.name} on ${link.label}`}
                    />
                  ))}
                </View>
              </View>
            ))}
          </View>
        ) : null}

        {user && currentFestival ? (
          <Button
            variant="ghost"
            size="sm"
            icon="flag-outline"
            label={MODERATION_COPY.reportSetAction}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            onPress={() => setReport(({ opens }) => ({ open: true, opens: opens + 1 }))}
          />
        ) : null}
        </Animated.View>
        {/* It stays mounted to slide out, and the key gives each open an empty form. */}
        {report.opens > 0 && currentFestival ? (
          <SetReportSheet
            key={report.opens}
            visible={report.open}
            festivalId={currentFestival.id}
            setId={set.id}
            setName={artistName}
            onClose={() => setReport(({ opens }) => ({ open: false, opens }))}
          />
        ) : null}
      </Animated.ScrollView>
    </View>
  );
}
