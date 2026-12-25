import { useEffect, useRef, useState, type ReactNode } from 'react';
import { View, Text, type TextInputInstance, Alert, Platform, Linking, AccessibilityInfo, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import * as Location from 'expo-location';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useCrewStore, useUIStore } from '@festie/shared/stores';
import { useFestivalEnded, useFestivalReadOnly } from '@festie/shared/hooks';
import { crewFormCopy } from '@festie/shared/utils/crewFormCopy';
import { COPY, MEETING_POINT_KINDS, meetingPointKind } from '@festie/shared/constants';
import {
  meetingTimeDisplay,
  meetingPointEditLine,
  meetAtForFestivalDay,
  meetAtForLocalDate,
  festivalDayTimeOf,
  resolveFestivalTimeZone,
  isPending,
  QUEUED_WRITE_MESSAGE,
  changedMeetingPointFields,
  splitMeetingPoints,
  meetingPointDirectionsUrl,
  MEETING_POINT_PAST_ERROR,
  MEETING_POINT_PAST_HINT,
  meetAtIsPast,
  formatInviteExpiry,
} from '@festie/shared/utils';
import { fetchPastMeetingPoints } from '@festie/shared/services';
import type { CrewMeetingPoint, Festival, FestivalDay } from '@festie/shared/types';
import { GUIDE_BUTTON } from '@festie/shared/constants/guideCopy';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';
import { makeStyles, typeStyle, useLargeText, useTokens, MAX_FONT_SCALE } from '../hooks/useTokens';
import { CONCEPT_IONICON } from '../lib/conceptIcons';
import { guideHref } from '../lib/guideRoute';
import { useHaptics } from '../hooks/useHaptics';
import { useUndoableRemove } from '../hooks/useUndoableRemove';
import { useNow } from '../hooks/useNow';
import AppSwitch from './AppSwitch';
import AppPressable from './AppPressable';
import Button from './Button';
import CrewSectionPlaceholder from './CrewSectionPlaceholder';
import CrewSyncMarker from './CrewSyncMarker';
import FestieIcon from './FestieIcon';
import { isInFlight, rowKey } from '@festie/shared/utils/inFlightRows';
import TextField from './TextField';
import RowActions from './RowActions';
import Sign from './Sign';
import CrewFormSheet from './crew/CrewFormSheet';
import { useStyles as useCrewStyles } from './crew/styles';
import { crewFormStyles } from './crew/formStyles';

// F4: capture the device's current GPS position via expo-location to fill
// latitude/longitude on create/edit, mirroring the web MeetingPointsTab. Permission
// denial gracefully falls back to the existing free-text location field (coords
// stay null). Map-pick is deferred to the offline-map slice. The shared
// CrewMeetingPoint type, crewStore optimistic placeholder, schema, and backend
// already accept latitude/longitude.

interface CrewMeetingPointsProps {
  crewId: string;
  currentUserId: string;
  isOwner: boolean;
  /** Active festival — supplies the zone so a recurring point's wall-clock is festival-framed. */
  festival?: Festival | null;
  /** Festival days — a recurring point resolves to one occurrence per day. */
  days?: readonly FestivalDay[];
  /**
   * Tap-to-create coords from the map's long-press (deep-linked here). When a new
   * pair arrives, the create form opens prefilled with these coords — the user
   * still fills the label and confirms "Add", so no write happens automatically.
   */
  prefillCoords?: { lat: number; lng: number; label?: string; location?: string; stageReference?: string } | null;
  /** Render only the create form (the map's meeting-point sheet): no toggle, list or Past group. */
  formOnly?: boolean;
  /** Called when the form closes (saved or cancelled) in `formOnly` mode. */
  onDone?: () => void;
  /** Called when the section starts or stops rendering nothing (archived festival with no points). */
  onEmptyChange?: (empty: boolean) => void;
  /** Width of the column that holds the list; without it, the list spans the window. */
  columnWidth?: number | null;
  /** The section title. It stands here so the add button can share its row. */
  heading?: ReactNode;
  /** The saved Home Base card, drawn between the title and the points. */
  homeBase?: ReactNode;
}

/** The sign of a meeting point type. The meet-up flag is drawn, the rest are Ionicons. */
function KindIcon({ icon, size, color }: { icon: (typeof MEETING_POINT_KINDS)[number]['icon']; size: number; color: string }) {
  if (icon === 'meetUp') return <FestieIcon name="meet" size={size} color={color} />;
  return <Ionicons name={CONCEPT_IONICON[icon]} size={size} color={color} />;
}

/** A meeting point is navigable by the compass only if it carries finite coords. */
function hasCoords(mp: CrewMeetingPoint): mp is CrewMeetingPoint & { latitude: number; longitude: number } {
  return (
    typeof mp.latitude === 'number' &&
    typeof mp.longitude === 'number' &&
    Number.isFinite(mp.latitude) &&
    Number.isFinite(mp.longitude)
  );
}

/**
 * Crew meeting points — list the crew's saved meeting spots and add new ones
 * (label + location + type, mirroring the server schema). Creators and owners
 * may remove a point. Uses the shared crewStore actions; the screen owns load.
 */
export default function CrewMeetingPoints({
  crewId,
  currentUserId,
  isOwner,
  festival,
  days = [],
  prefillCoords = null,
  formOnly = false,
  onDone,
  onEmptyChange,
  columnWidth,
  heading,
  homeBase,
}: CrewMeetingPointsProps) {
  const t = useTokens();
  const pickerTheme = useUIStore((s) => s.theme) === 'daylight' ? 'light' : 'dark';
  const router = useRouter();
  const haptics = useHaptics();
  const styles = useStyles();
  const crewStyles = useCrewStyles();

  // Anchor a recurring point's time-of-day in the festival's zone when known,
  // else the device-local frame (resolveFestivalTimeZone returns undefined).
  const timeZone = resolveFestivalTimeZone(festival);

  const meetingPoints = useCrewStore((s) => s.meetingPoints);
  const status = useCrewStore((s) => s.sectionStatus.meetingPoints);
  const loadMeetingPoints = useCrewStore((s) => s.loadMeetingPoints);
  // Three 44pt buttons leave the label too little width on a narrow screen or at large text.
  const windowWidth = useWindowDimensions().width;
  const width = columnWidth ?? windowWidth;
  const stackActions = useLargeText() || width < 400;
  const locationRef = useRef<TextInputInstance>(null);
  const createMeetingPoint = useCrewStore((s) => s.createMeetingPoint);
  const updateMeetingPoint = useCrewStore((s) => s.updateMeetingPoint);
  const deleteMeetingPoint = useCrewStore((s) => s.deleteMeetingPoint);
  const setMeetingPointComing = useCrewStore((s) => s.setMeetingPointComing);
  // The invite card of a solo crew already holds the Find tab's one filled button.
  const inviteCardShown = useCrewStore(
    (s) =>
      (s.crewMembers.length || (s.activeCrew?.members?.length ?? 0)) <= 1 &&
      !!s.activeCrew?.inviteCode &&
      formatInviteExpiry(s.activeCrew.inviteExpiresAt) !== 'Expired'
  );

  const { hiddenIds, remove } = useUndoableRemove(
    (id) => deleteMeetingPoint(crewId, id),
    "Couldn't remove the meeting point. Try again.",
  );

  const readOnly = useFestivalReadOnly();
  // Festival over: the add button hides. Points already there stay as they are.
  const ended = useFestivalEnded(useCrewStore((s) => s.activeCrew));
  const [showForm, setShowForm] = useState(formOnly);
  // The point as it was when its edit began, so a save sends only what the user changed.
  const [editing, setEditing] = useState<CrewMeetingPoint | null>(null);
  const editingId = editing?.id ?? null;
  const [label, setLabel] = useState('');
  const [location, setLocation] = useState('');
  // Not typed on this form: the map or a poll sets it, and an edit must keep it.
  const [stageRef, setStageRef] = useState('');
  const [type, setType] = useState<string>(MEETING_POINT_KINDS[0].type);
  // 055: when on, the point repeats every festival day at its time-of-day.
  const [recursDaily, setRecursDaily] = useState(false);
  // Optional meeting time: a festival day (index into `days`) plus a wall-clock time.
  const [dayIndex, setDayIndex] = useState<number | null>(null);
  const [time, setTime] = useState<{ hours: number; minutes: number } | null>(null);
  const [showIosTimePicker, setShowIosTimePicker] = useState(false);
  // A festival with no days has no chips: the date comes from a device-local date picker.
  const [freeDate, setFreeDate] = useState<Date | null>(null);
  const [showIosDatePicker, setShowIosDatePicker] = useState(false);
  // An edit sends meetAt/recursDaily only after the user touches the time controls,
  // so a label edit cannot clear a time the day chips cannot show (or with no days).
  const [timeTouched, setTimeTouched] = useState(false);
  const [createBusy, setCreateBusy] = useState(false);
  // F4: optional captured GPS coords. null = no coord (free-text only).
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const nowMs = useNow(60_000);
  // A one-shot point moves to Past 30 minutes after its time; the server lists the last 12 hours.
  const [pastPoints, setPastPoints] = useState<CrewMeetingPoint[]>([]);
  const [pastFailed, setPastFailed] = useState(false);
  // The crew whose past points loaded, so a crew switch counts as not loaded yet.
  const [pastLoadedFor, setPastLoadedFor] = useState<string | null>(null);
  const pastLoaded = pastLoadedFor === crewId;
  const [pastAttempt, setPastAttempt] = useState(0);
  useEffect(() => {
    if (formOnly || !crewId) return;
    let cancelled = false;
    fetchPastMeetingPoints(crewId)
      .then((rows) => {
        if (cancelled) return;
        setPastPoints(rows);
        setPastFailed(false);
        setPastLoadedFor(crewId);
      })
      .catch(() => {
        if (!cancelled) setPastFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [crewId, meetingPoints.length, formOnly, pastAttempt]);

  const reset = () => {
    setLabel('');
    setLocation('');
    setStageRef('');
    setType(MEETING_POINT_KINDS[0].type);
    setRecursDaily(false);
    setDayIndex(null);
    setFreeDate(null);
    setTime(null);
    setShowIosTimePicker(false);
    setShowIosDatePicker(false);
    setTimeTouched(false);
    setCoords(null);
    setLocating(false);
    setShowForm(false);
    setEditing(null);
    if (formOnly) onDone?.();
  };

  const fields = { label, location, stageRef, type, recursDaily, dayIndex, freeDate, time, timeTouched, coords };
  // A new point closed without saving. The add button opens it again, and an edit in between leaves it alone.
  const [draft, setDraft] = useState<typeof fields | null>(null);

  const openWith = (from: typeof fields) => {
    setLabel(from.label);
    setLocation(from.location);
    setStageRef(from.stageRef);
    setType(from.type);
    setRecursDaily(from.recursDaily);
    setDayIndex(from.dayIndex);
    setFreeDate(from.freeDate);
    setTime(from.time);
    setTimeTouched(from.timeTouched);
    setCoords(from.coords);
    setShowForm(true);
  };

  const openCreate = () => {
    openWith(draft ?? fields);
    setDraft(null);
  };

  const closeForm = () => {
    // A save that lands later resets the form, which must still be that edit.
    if (createBusy) return;
    if (!editing) setDraft(fields);
    reset();
  };

  const startEdit = (point: CrewMeetingPoint) => {
    setEditing(point);
    setLabel(point.label);
    setLocation(point.location);
    setStageRef(point.stage_reference ?? '');
    setType(meetingPointKind(point.type).type);
    setRecursDaily(!!point.recurs_daily);
    const parsed = point.meet_at ? festivalDayTimeOf(point.meet_at, days, timeZone) : null;
    setDayIndex(parsed ? parsed.dayIndex : null);
    setFreeDate(null);
    setTime(parsed ? { hours: parsed.hours, minutes: parsed.minutes } : null);
    setShowIosTimePicker(false);
    setShowIosDatePicker(false);
    setTimeTouched(false);
    // F4: pre-fill captured coords on edit (null for legacy free-text points).
    setCoords(
      typeof point.latitude === 'number' && typeof point.longitude === 'number'
        ? { lat: point.latitude, lng: point.longitude }
        : null,
    );
    setShowForm(true);
  };

  // Tap-to-create: when the map deep-links a new long-press coordinate, open a
  // fresh create form prefilled with those coords. Keyed off the lat,lng string
  // so the same pair only applies once (a re-render with unchanged params is a
  // no-op); a new tap re-opens. The user still types a label and taps "Add" —
  // the write stays user-gated.
  const lastPrefillRef = useRef<string | null>(null);
  useEffect(() => {
    if (!prefillCoords) return;
    const key = `${prefillCoords.lat},${prefillCoords.lng},${prefillCoords.label ?? ''}`;
    if (lastPrefillRef.current === key) return;
    lastPrefillRef.current = key;
    setEditing(null);
    setLabel(prefillCoords.label ?? '');
    setLocation(prefillCoords.location ?? '');
    setStageRef(prefillCoords.stageReference ?? '');
    setType(MEETING_POINT_KINDS[0].type);
    setRecursDaily(false);
    setDayIndex(null);
    setFreeDate(null);
    setTime(null);
    setShowIosTimePicker(false);
    setShowIosDatePicker(false);
    setTimeTouched(false);
    setCoords({ lat: prefillCoords.lat, lng: prefillCoords.lng });
    setShowForm(true);
  }, [prefillCoords]);

  // F4: capture the device's current position via expo-location. Requests
  // foreground permission; graceful denial keeps the typed free-text location
  // (coords stay null). Mirrors the web MeetingPointsTab captureLocation.
  const captureLocation = async () => {
    if (locating) return;
    setLocating(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert(
          'Location permission denied',
          'Using the typed location instead. You can enable location access in Settings.',
        );
        return;
      }
      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      });
      setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
    } catch {
      Alert.alert('Location unavailable', "Couldn't get your location. Using the typed location instead.");
    } finally {
      setLocating(false);
    }
  };

  const openDirections = (point: CrewMeetingPoint) => {
    Linking.openURL(meetingPointDirectionsUrl(point)).catch(() => {
      useUIStore.getState().showToast("Couldn't open directions. Try again.", { kind: 'error' });
    });
  };

  const timePickerValue = () => {
    const d = new Date();
    d.setHours(time?.hours ?? 12, time?.minutes ?? 0, 0, 0);
    return d;
  };
  const timeLabel = time ? timePickerValue().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : null;

  const pickTime = () => {
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: timePickerValue(),
        mode: 'time',
        onChange: (_evt, selected) => {
          if (selected) {
            setTime({ hours: selected.getHours(), minutes: selected.getMinutes() });
            setTimeTouched(true);
          }
        },
      });
    } else {
      // The wheel opens on 12:00 and reports only moves, so what it shows must be the value.
      if (!time) {
        setTime({ hours: 12, minutes: 0 });
        setTimeTouched(true);
      }
      setShowIosTimePicker((v) => !v);
    }
  };

  const pickDate = () => {
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: freeDate ?? new Date(),
        mode: 'date',
        onChange: (_evt, selected) => {
          if (selected) {
            setFreeDate(selected);
            setTimeTouched(true);
          }
        },
      });
    } else {
      // Same as the wheel: the calendar opens on today.
      if (!freeDate) {
        setFreeDate(new Date());
        setTimeTouched(true);
      }
      setShowIosDatePicker((v) => !v);
    }
  };

  const hasDays = days.length > 0;
  const dateChosen = hasDays ? dayIndex !== null : freeDate !== null;
  const dateLabel = freeDate ? freeDate.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }) : null;

  const meetAt = !time
    ? null
    : hasDays
      ? dayIndex !== null && days[dayIndex]
        ? meetAtForFestivalDay(days[dayIndex], time.hours, time.minutes, timeZone)
        : null
      : freeDate
        ? meetAtForLocalDate(freeDate, time.hours, time.minutes)
        : null;

  // A picked day with no time would save an untimed point, so wait for the time.
  // An edit that leaves the time alone may keep a time that has since passed.
  const pastTime = (!editingId || timeTouched) && meetAtIsPast(meetAt, recursDaily, nowMs);
  const missing = !label.trim() || !location.trim()
    ? crewFormCopy.meetingPoint.needsFields
    : dateChosen && !time
      ? crewFormCopy.meetingPoint.needsTime
      : null;
  const canCreate = !!label.trim() && !!location.trim() && (dayIndex === null || !!time) && (freeDate === null || !!time) && !pastTime;

  // The keyboard path and the Add button share the canCreate gate.
  // A new point shows before the POST answers (the store inserts it), so its form closes at once and the
  // answer settles in the background. A failed add (the store surfaces the error) hands the form back.
  const createAtOnce = (request: Parameters<typeof createMeetingPoint>[1]) => {
    const snapshot = fields;
    reset();
    createMeetingPoint(crewId, request)
      .then((saved) => {
        // Queued offline: the row shows "Not sent yet"; say so to screen readers too.
        if (isPending(saved)) AccessibilityInfo.announceForAccessibility(QUEUED_WRITE_MESSAGE);
      })
      .catch(() => {
        // An edit opened meanwhile would otherwise save these values onto its row.
        setEditing(null);
        openWith(snapshot);
      });
  };

  const handleCreate = async () => {
    if (!canCreate || createBusy) return;
    const stageReference = stageRef.trim() || null;
    // F4: send captured coords, or null to clear them on edit.
    const latitude = coords ? coords.lat : null;
    const longitude = coords ? coords.lng : null;
    const timeFields = { meetAt, recursDaily: meetAt ? recursDaily : false };
    const createRequest = { label: label.trim(), location: location.trim(), type, stageReference, latitude, longitude, ...timeFields };
    // The standalone form (Map tab) closes its screen on reset, so it keeps waiting for the answer.
    if (!editingId && !formOnly) {
      createAtOnce(createRequest);
      return;
    }
    // The server refuses an edit without a field, so an untouched one just closes.
    if (editing && !timeTouched && Object.keys(changedMeetingPointFields(editing, createRequest)).length === 0) {
      reset();
      return;
    }
    setCreateBusy(true);
    try {
      let saved: CrewMeetingPoint;
      if (editing) {
        saved = await updateMeetingPoint(crewId, editing.id, {
          ...changedMeetingPointFields(editing, {
            label: label.trim(),
            location: location.trim(),
            type,
            stageReference,
            latitude,
            longitude,
          }),
          ...(timeTouched ? timeFields : {}),
        });
      } else {
        saved = await createMeetingPoint(crewId, createRequest);
      }
      // Queued offline: the row shows "Not sent yet"; say so to screen readers too.
      if (isPending(saved)) AccessibilityInfo.announceForAccessibility(QUEUED_WRITE_MESSAGE);
      reset();
    } catch {
      // The crew tab renders the crew store's error; the standalone form (Map tab) does not, so toast it.
      if (formOnly) {
        useUIStore
          .getState()
          .showToast(useCrewStore.getState().error ?? "Couldn't save the meeting point. Try again.", { kind: 'error' });
      }
    } finally {
      setCreateBusy(false);
    }
  };

  const handleRemove = (point: CrewMeetingPoint) => {
    haptics.tap();
    remove(point.id, point.label);
  };

  const toggleComing = (point: CrewMeetingPoint, coming: boolean) => {
    haptics.tap();
    setMeetingPointComing(crewId, point.id, currentUserId, coming).catch(() => {
      useUIStore.getState().showToast("Couldn't update. Try again.", { kind: 'error' });
    });
  };

  const visiblePoints = meetingPoints.filter((p) => !hiddenIds.has(p.id));
  const { current, past } = splitMeetingPoints(visiblePoints, pastPoints, nowMs);
  const noPoints = current.length === 0 && past.length === 0;
  const nothingToShow = readOnly && !formOnly && status === 'loaded' && pastLoaded && !pastFailed && noPoints;
  useEffect(() => {
    onEmptyChange?.(nothingToShow);
  }, [nothingToShow, onEmptyChange]);
  // An archived festival offers no "add" empty state, so its placeholder stays until the past points settle.
  const pastPending = readOnly && !pastLoaded && !pastFailed;
  const renderRow = (point: CrewMeetingPoint, isPast: boolean) => {
    // A queued create has no server id yet, so it cannot be edited or removed.
    const canRemove = !readOnly && !isPast && !isPending(point) && (point.created_by === currentUserId || isOwner);
    const isEmergency = point.type === 'emergency';
    const comingMine = point.coming?.includes(currentUserId) ?? false;
    const comingCount = point.coming?.length ?? 0;
    // 055: resolve the point's display time honoring daily recurrence.
    // Recurring → "daily 3:00 PM"; one-shot → "Sat 3:00 PM"; no meetAt → ''.
    const timeDisplay = meetingTimeDisplay(point.meet_at, point.recurs_daily, days, new Date(), timeZone);
    const editLine = meetingPointEditLine(point, { timeZone, now: new Date() });
    return (
      <View
        key={rowKey(point)}
        style={[
          styles.pointRow,
          stackActions && styles.pointRowStacked,
          isEmergency && styles.pointRowEmergency,
          isPast && styles.pointRowPast,
        ]}
      >
        <View style={styles.pointInfo}>
          <View style={styles.pointTitleRow}>
            <Text style={styles.pointLabel} numberOfLines={2}>
              {point.label}
            </Text>
            <Text style={styles.pointType} numberOfLines={1}>{meetingPointKind(point.type).label}</Text>
            {point.recurs_daily ? (
              <View style={styles.recurBadge} accessible accessibilityLabel="Repeats daily">
                <Ionicons name="repeat" size={t.iconSize.xs} color={t.colors.accent.aqua} />
                <Text style={styles.recurBadgeText}>Daily</Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.pointLocation} numberOfLines={3}>
            {point.location}
          </Text>
          <CrewSyncMarker item={point} />
          {point.stage_reference ? (
            <Text style={styles.pointStage} numberOfLines={2}>
              Near {point.stage_reference}
            </Text>
          ) : null}
          {timeDisplay.label ? (
            <View style={styles.pointTimeRow}>
              <Ionicons name="time-outline" size={t.iconSize.xs} color={t.colors.accent.aqua} />
              <Text style={styles.pointTime} numberOfLines={1}>
                {isPast && !point.recurs_daily ? `Was ${timeDisplay.label}` : timeDisplay.label}
              </Text>
            </View>
          ) : null}
          {editLine ? (
            <Text style={styles.pointEditLine} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {editLine}
            </Text>
          ) : null}
          {!isPast && !isPending(point) ? (
            <View style={styles.comingRow}>
              {readOnly ? null : (
              <AppPressable
                onPress={() => toggleComing(point, !comingMine)}
                disabled={isInFlight(point)}
                style={[styles.comingButton, comingMine && styles.comingButtonOn]}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityState={{ selected: comingMine }}
                accessibilityLabel={`I'll be there: ${point.label}`}
              >
                <Text style={[styles.comingText, comingMine && styles.comingTextOn]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  {comingMine ? "✓ I'll be there" : "I'll be there"}
                </Text>
              </AppPressable>
              )}
              {comingCount > 0 ? (
                <Text style={styles.comingCount} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  {comingCount} coming
                </Text>
              ) : null}
            </View>
          ) : null}
        </View>
        <View style={[styles.rowActions, stackActions && styles.rowActionsStacked]}>
          {!readOnly && !isPast && hasCoords(point) ? (
            <AppPressable
              onPress={() => router.push(guideHref(`mp:${point.id}`))}
              style={styles.iconButton}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`${GUIDE_BUTTON.guide} to ${point.label}`}
            >
              <Sign name="arrow-up" size={t.iconSize.action} color={t.colors.accent.aqua} />
            </AppPressable>
          ) : null}
          {isPast && !point.recurs_daily ? null : (
            <AppPressable
              onPress={() => openDirections(point)}
              style={styles.iconButton}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`Directions to ${point.label}`}
            >
              <Ionicons name="navigate-outline" size={t.iconSize.action} color={t.colors.accent.aqua} />
            </AppPressable>
          )}
          {canRemove ? (
            <RowActions
              name={point.label}
              actions={[{ key: 'edit', label: 'Edit' }, { key: 'remove', label: 'Remove', destructive: true }]}
              onSelect={(key) => (key === 'edit' ? startEdit(point) : handleRemove(point))}
              disabled={isInFlight(point)}
            />
          ) : null}
        </View>
      </View>
    );
  };

  if (nothingToShow) return null;

  const formTitle = editingId ? COPY.meetingPoint.edit : COPY.meetingPoint.add;
  const formFields = (
    <>
      <View style={styles.typeGrid}>
        {MEETING_POINT_KINDS.map((entry) => {
          const active = type === entry.type;
          return (
            <AppPressable
              key={entry.type}
              style={[styles.typeChip, active && styles.typeChipActive]}
              onPress={() => setType(entry.type)}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`Meeting point type ${entry.label}`}
            >
              <KindIcon
                icon={entry.icon}
                size={t.iconSize.xs}
                color={active ? t.colors.accent.aqua : t.colors.text.secondary}
              />
              <Text style={[styles.typeChipText, active && styles.typeChipTextActive]}>{entry.label} </Text>
            </AppPressable>
          );
        })}
      </View>
      <Text style={styles.fieldLabel}>{crewFormCopy.meetingPoint.name}</Text>
      <TextField
        testID="mp-label-input"
        style={styles.fieldFlush}
        placeholder="e.g. Main entrance"
        value={label}
        onChangeText={setLabel}
        maxLength={100}
        returnKeyType="next"
        blurOnSubmit={false}
        onSubmitEditing={() => locationRef.current?.focus()}
        accessibilityLabel={crewFormCopy.meetingPoint.nameSpoken}
      />
      <Text style={styles.fieldLabel}>{crewFormCopy.meetingPoint.place}</Text>
      <TextField
        inputRef={locationRef}
        testID="mp-location-input"
        style={styles.fieldFlush}
        placeholder="e.g. Near the food court"
        value={location}
        // A newly typed place makes the old "Near <stage>" line wrong.
        onChangeText={(text) => {
          setLocation(text);
          setStageRef('');
        }}
        maxLength={200}
        returnKeyType="done"
        accessibilityLabel={crewFormCopy.meetingPoint.placeSpoken}
      />
      {/* F4: optional GPS capture. Falls back to free-text on denial. */}
      <View style={styles.captureRow}>
        <Button
          variant="utility"
          size="sm"
          icon="locate-outline"
          label="Use my location"
          loadingLabel="Locating…"
          loading={locating}
          onPress={captureLocation}
        />
        {coords ? (
          <View style={styles.coordChip}>
            <Ionicons name="checkmark" size={t.iconSize.xs} color={t.colors.accent.aqua} />
            <Text style={styles.coordChipText}>{crewFormCopy.meetingPoint.pinned}</Text>
            <AppPressable
              onPress={() => setCoords(null)}
              style={styles.clearCoordButton}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel={crewFormCopy.meetingPoint.removePin}
            >
              <Ionicons name="close" size={t.iconSize.xs} color={t.colors.accent.aqua} />
            </AppPressable>
          </View>
        ) : null}
      </View>

      <View style={styles.meetAtBlock}>
        <Text style={styles.fieldLabel}>Meet at (optional)</Text>
        <View style={styles.typeGrid}>
          <AppPressable
            style={[styles.typeChip, !dateChosen && styles.typeChipActive]}
            onPress={() => {
              setDayIndex(null);
              setFreeDate(null);
              setTime(null);
              setShowIosTimePicker(false);
              setShowIosDatePicker(false);
              setTimeTouched(true);
            }}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityState={{ selected: !dateChosen }}
            accessibilityLabel="No time"
          >
            <Text style={[styles.typeChipText, !dateChosen && styles.typeChipTextActive]}>No time</Text>
          </AppPressable>
          {days.map((day, i) => {
            const active = dayIndex === i;
            const dayText = day.label || `Day ${i + 1}`;
            return (
              <AppPressable
                key={day.id}
                style={[styles.typeChip, active && styles.typeChipActive]}
                onPress={() => {
                  setDayIndex(i);
                  setTimeTouched(true);
                }}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`Meet on ${dayText}`}
              >
                <Text style={[styles.typeChipText, active && styles.typeChipTextActive]}>{dayText}</Text>
              </AppPressable>
            );
          })}
        </View>
        {!hasDays ? (
          <AppPressable
            style={styles.input}
            onPress={pickDate}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={`Meeting date, ${dateLabel ?? 'not set'}, change`}
          >
            <Text style={dateLabel ? styles.timeFieldText : styles.timeFieldPlaceholder}>{dateLabel ?? 'Pick a date'}</Text>
            <Ionicons name="calendar-outline" size={t.iconSize.md} color={t.colors.text.secondary} />
          </AppPressable>
        ) : null}
        {!hasDays && Platform.OS === 'ios' && showIosDatePicker ? (
          <DateTimePicker
            style={styles.picker}
            value={freeDate ?? new Date()}
            mode="date"
            display="inline"
            onChange={(_evt, selected) => {
              if (selected) {
                setFreeDate(selected);
                setTimeTouched(true);
              }
            }}
            themeVariant={pickerTheme}
            textColor={t.colors.text.primary}
          />
        ) : null}
        {dateChosen ? (
          <AppPressable
            style={styles.input}
            onPress={pickTime}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={`Meeting time, ${timeLabel ?? 'not set'}, change`}
          >
            <Text style={timeLabel ? styles.timeFieldText : styles.timeFieldPlaceholder}>{timeLabel ?? 'Pick a time'}</Text>
            <Ionicons name="time-outline" size={t.iconSize.md} color={t.colors.text.secondary} />
          </AppPressable>
        ) : null}
        {pastTime ? (
          <Text style={styles.pastError} accessibilityRole="alert">
            {MEETING_POINT_PAST_ERROR}
          </Text>
        ) : dateChosen && time && !recursDaily ? (
          <Text style={styles.pastHint}>{MEETING_POINT_PAST_HINT}</Text>
        ) : null}
        {dateChosen && Platform.OS === 'ios' && showIosTimePicker ? (
          <DateTimePicker
            style={styles.picker}
            value={timePickerValue()}
            mode="time"
            display="spinner"
            onChange={(_evt, selected) => {
              if (selected) {
                setTime({ hours: selected.getHours(), minutes: selected.getMinutes() });
                setTimeTouched(true);
              }
            }}
            themeVariant={pickerTheme}
            textColor={t.colors.text.primary}
          />
        ) : null}
      </View>

      {/* 055: daily-recurrence toggle. On → the point repeats every festival
          day at its time-of-day (rendered "daily 3:00 PM"). */}
      {meetAt ? (
        <View style={styles.toggleRow}>
          <View style={styles.toggleBody}>
            <Text style={styles.toggleTitle}>Repeats daily</Text>
            <Text style={styles.toggleHint} numberOfLines={2}>
              Meet here at the same time every festival day.
            </Text>
          </View>
          <AppSwitch
            value={recursDaily}
            onValueChange={(v) => {
              setRecursDaily(v);
              setTimeTouched(true);
            }}
            accessibilityLabel="Repeats daily"
          />
        </View>
      ) : null}
    </>
  );
  const formButton = (
    <>
      <Button
        label={editingId ? 'Save' : 'Add'}
        loading={createBusy}
        loadingLabel={editingId ? 'Saving…' : 'Adding…'}
        disabled={!canCreate}
        onPress={handleCreate}
        accessibilityLabel={editingId ? 'Save meeting point' : 'Add meeting point'}
        accessibilityHint={missing ?? undefined}
        maxFontSizeMultiplier={MAX_FONT_SCALE}
      />
      {missing ? <Text style={styles.toggleHint} maxFontSizeMultiplier={MAX_FONT_SCALE}>{missing}</Text> : null}
    </>
  );

  return (
    <View style={styles.container}>
      {formOnly ? null : (
        <>
          <View style={crewStyles.sectionHead}>
            {heading}
            {readOnly || ended || showForm ? null : (
              <Button
                variant={inviteCardShown ? 'secondary' : 'primary'}
                icon="add"
                label="Add meeting point"
                size="sm"
                onPress={openCreate}
                accessibilityLabel="Add meeting point"
              />
            )}
          </View>
          {homeBase}
        </>
      )}
      {readOnly ? (
        <Text style={styles.toggleHint}>{crewFormCopy.readOnly}</Text>
      ) : !formOnly ? (
        <CrewFormSheet visible={showForm} title={formTitle} onClose={closeForm} footer={formButton}>
          {formFields}
        </CrewFormSheet>
      ) : showForm ? (
        <View style={styles.formBox}>
          <View style={styles.formHeader}>
            <Text style={styles.formTitle} accessibilityRole="header">{formTitle}</Text>
            <AppPressable
              onPress={reset}
              style={styles.iconButton}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={editingId ? 'Cancel editing meeting point' : 'Cancel new meeting point'}
            >
              <Ionicons name="close" size={t.iconSize.action} color={t.colors.text.secondary} />
            </AppPressable>
          </View>
          {formFields}
          {formButton}
        </View>
      ) : null}

      {!formOnly && current.length === 0 && past.length > 0 ? (
        <Text style={styles.toggleHint}>No meeting points right now.</Text>
      ) : null}
      {formOnly ? null : noPoints && (status !== 'loaded' || pastPending) ? (
        <CrewSectionPlaceholder
          status={status}
          noun="meeting points"
          onRetry={() => void loadMeetingPoints(crewId).catch(() => {})}
        />
      ) : noPoints ? (
        <Text style={styles.fieldLabel}>No meeting points yet.</Text>
      ) : (
        current.map((point) => renderRow(point, false))
      )}
      {!formOnly && pastFailed ? (
        <View style={styles.pastErrorRow}>
          <Text style={styles.toggleHint}>Couldn&apos;t load past points.</Text>
          <AppPressable
            onPress={() => setPastAttempt((n) => n + 1)}
            style={styles.iconButton}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={`${RETRY_LABEL}: load past meeting points`}
          >
            <Text style={styles.toggleTitle}>{RETRY_LABEL}</Text>
          </AppPressable>
        </View>
      ) : null}
      {!formOnly && past.length > 0 ? (
        <>
          <Text style={styles.pastHeading}>Past</Text>
          {past.map((point) => renderRow(point, true))}
        </>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  ...crewFormStyles(t),
  typeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: t.spacing[2],
  },
  typeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[1],
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[2],
    minHeight: 44,
    borderRadius: t.radii.pill,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.input,
  },
  clearCoordButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  typeChipActive: {
    borderColor: t.colors.accent.aqua,
    backgroundColor: t.colors.ring.aqua,
  },
  typeChipText: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  typeChipTextActive: {
    color: t.colors.accent.aqua,
  },
  input: {
    backgroundColor: t.colors.bg.input,
    borderWidth: 1,
    borderColor: t.colors.border.input,
    borderRadius: t.radii.default,
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[3],
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: t.spacing[2],
  },
  // The iOS wheel and calendar set their own width, so only alignment can centre them.
  picker: { alignSelf: 'center' },
  captureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: t.spacing[2],
  },
  coordChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[1],
    paddingHorizontal: t.spacing[2],
    paddingVertical: t.spacing[1],
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.ring.aqua,
  },
  coordChipText: {
    ...typeStyle('caption'),
    color: t.colors.accent.aqua,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
    paddingVertical: t.spacing[1],
  },
  toggleBody: {
    flex: 1,
    gap: 2,
  },
  toggleTitle: {
    ...typeStyle('label'),
    color: t.colors.text.primary,
  },
  toggleHint: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
  meetAtBlock: {
    gap: t.spacing[2],
  },
  timeFieldText: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
  },
  timeFieldPlaceholder: {
    ...typeStyle('body'),
    color: t.colors.text.placeholder,
  },
  rowActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[1],
  },
  pointRowStacked: {
    flexWrap: 'wrap',
  },
  rowActionsStacked: {
    flexBasis: '100%',
    justifyContent: 'flex-end',
  },
  pointRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.light,
    backgroundColor: t.colors.bg.card,
  },
  // Opacity pushed muted text under 4.5:1; a dashed border marks past rows instead.
  pointRowPast: {
    borderStyle: 'dashed',
  },
  pastHint: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
  pastError: {
    ...typeStyle('caption'),
    color: t.colors.text.danger,
  },
  pastErrorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  pastHeading: {
    ...typeStyle('label'),
    color: t.colors.text.muted,
  },
  pointRowEmergency: {
    borderColor: t.colors.accent.coral,
  },
  pointInfo: {
    flex: 1,
    gap: t.spacing[1],
  },
  pointTitleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: t.spacing[2],
  },
  pointLabel: {
    ...typeStyle('label'),
    color: t.colors.text.primary,
    flexShrink: 1,
  },
  pointType: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
    textTransform: 'uppercase',
    flexShrink: 0,
  },
  recurBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: t.spacing[2],
    paddingVertical: 2,
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.ring.aqua,
  },
  recurBadgeText: {
    ...typeStyle('caption'),
    color: t.colors.accent.aqua,
  },
  pointLocation: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  comingRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  comingButton: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: t.spacing[3],
    borderRadius: t.radii.pill,
    borderWidth: 1,
    borderColor: t.colors.border.default,
  },
  comingButtonOn: {
    borderColor: t.colors.accent.aqua,
    backgroundColor: t.colors.ring.aqua,
  },
  comingText: {
    ...typeStyle('label'),
    color: t.colors.text.secondary,
  },
  comingTextOn: {
    color: t.colors.accent.aqua,
  },
  comingCount: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  pointStage: {
    ...typeStyle('caption'),
    color: t.colors.accent.aqua,
  },
  pointTimeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[1],
  },
  pointTime: {
    ...typeStyle('caption'),
    color: t.colors.accent.aqua,
    flexShrink: 1,
  },
  pointEditLine: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
}));
