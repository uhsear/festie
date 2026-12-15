import { useRef, useState } from 'react';
import { View, Text, TextInput, type TextInputInstance, AccessibilityInfo, Platform } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { duration as motionDuration, staggerDelay } from '@festie/shared/tokens';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useCrewStore, useFestivalStore, useUIStore } from '@festie/shared/stores';
import type { CrewRideOffer } from '@festie/shared/types';
import { useFestivalReadOnly } from '@festie/shared/hooks';
import { crewFormCopy } from '@festie/shared/utils/crewFormCopy';
import {
  isPending,
  QUEUED_WRITE_MESSAGE,
  resolveFestivalTimeZone,
  rideDayOptions,
  rideDepartIso,
  rideDirectionLabel,
  ridePassengersLine,
  rideSeatAction,
  rideSeatsLine,
  rideTimeLabel,
  rideTimeParts,
} from '@festie/shared/utils';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import { useHaptics } from '../hooks/useHaptics';
import { useReduceMotion } from '../hooks/useReduceMotion';
import { useFormShown } from '../hooks/useFormShown';
import { useUndoableRemove } from '../hooks/useUndoableRemove';
import AppPressable from './AppPressable';
import Button from './Button';
import EmptyState from './EmptyState';
import CrewSyncMarker from './CrewSyncMarker';
import CrewSectionPlaceholder from './CrewSectionPlaceholder';
import { festivalForCrew } from '../lib/crewFestival';
import { formatClockTime } from '../lib/accountFormat';

type Direction = 'to_festival' | 'home';
const DIRECTIONS: { value: Direction; label: string }[] = [
  { value: 'to_festival', label: 'To the festival' },
  { value: 'home', label: 'Heading home' },
];

/** `HH:MM` as a Date on an arbitrary day, for the native picker's `value`. */
function timeToDate(time: string): Date {
  const [h, m] = time.split(':').map(Number);
  return new Date(2000, 0, 1, h ?? 12, m ?? 0);
}

/** A picked Date as `HH:MM` (24h). */
function dateToTime(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

interface CrewRidesProps {
  crewId: string;
  currentUserId: string;
  isOwner: boolean;
  /** Called with the form's y offset when it opens, so the parent can scroll to it. */
  onFormShown?: (y: number) => void;
}

/**
 * Crew carpool / ride board (M2 logistics) — a shared "who's driving" board.
 * Offline-native: reads/writes go through the crewStore, so an offer posted with
 * no signal renders optimistically and reconciles when the queued POST replays
 * (same pattern as packing). Each row is a ride OFFER — driver, direction, seats,
 * where they're leaving from and when (festival time). Members take or leave a
 * seat; the poster or the owner edits the ride. The screen owns loading.
 */
export default function CrewRides({ crewId, currentUserId, isOwner, onFormShown }: CrewRidesProps) {
  const t = useTokens();
  const pickerTheme = useUIStore((s) => s.theme) === 'daylight' ? 'light' : 'dark';
  const styles = useStyles();
  const haptics = useHaptics();
  const reduceMotion = useReduceMotion();

  const offers = useCrewStore((s) => s.rideOffers);
  const status = useCrewStore((s) => s.sectionStatus.rides);
  const loadRides = useCrewStore((s) => s.loadRides);
  const createRideOffer = useCrewStore((s) => s.createRideOffer);
  const updateRideOffer = useCrewStore((s) => s.updateRideOffer);
  const deleteRideOffer = useCrewStore((s) => s.deleteRideOffer);
  const takeRideSeat = useCrewStore((s) => s.takeRideSeat);
  const leaveRideSeat = useCrewStore((s) => s.leaveRideSeat);
  const crewMembers = useCrewStore((s) => s.crewMembers);
  const activeCrew = useCrewStore((s) => s.activeCrew);
  const members = crewMembers.length ? crewMembers : (activeCrew?.members ?? []);
  const currentFestival = useFestivalStore((s) => s.currentFestival);
  const festivalDays = useFestivalStore((s) => s.days);
  // The schedule tab's festival can differ from the crew's: frame times only when it matches.
  const crewFestival = festivalForCrew(activeCrew, currentFestival);
  const timeZone = resolveFestivalTimeZone(crewFestival);
  const dayOptions = crewFestival ? rideDayOptions(festivalDays, timeZone) : [];
  const myMember = members.find((m) => m.userId === currentUserId);
  const myName = myMember?.name || myMember?.username || '';

  const { hiddenIds, remove } = useUndoableRemove(
    (id) => deleteRideOffer(crewId, id),
    "Couldn't remove the ride. Try again.",
  );

  const readOnly = useFestivalReadOnly();
  const [showForm, setShowForm] = useState(false);
  const onFormLayout = useFormShown(showForm, onFormShown);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [direction, setDirection] = useState<Direction>('to_festival');
  const [dayDate, setDayDate] = useState('');
  const [time, setTime] = useState('');
  const [showIosTime, setShowIosTime] = useState(false);
  const [seatBusyId, setSeatBusyId] = useState<string | null>(null);
  const [driver, setDriver] = useState('');
  const [seats, setSeats] = useState('');
  const [departFrom, setDepartFrom] = useState('');
  const [departAt, setDepartAt] = useState('');
  const [note, setNote] = useState('');
  const [createBusy, setCreateBusy] = useState(false);
  const [focusedField, setFocusedField] = useState<'driver' | 'seats' | 'from' | 'at' | 'note' | null>(null);

  const seatsRef = useRef<TextInputInstance>(null);
  const atRef = useRef<TextInputInstance>(null);
  const noteRef = useRef<TextInputInstance>(null);

  const reset = () => {
    setDriver('');
    setSeats('');
    setDepartFrom('');
    setDepartAt('');
    setNote('');
    setDirection('to_festival');
    setDayDate('');
    setTime('');
    setShowIosTime(false);
    setEditingId(null);
    setShowForm(false);
  };

  const openCreate = () => {
    reset();
    setDriver(myName);
    setShowForm(true);
  };

  const openEdit = (offer: CrewRideOffer) => {
    reset();
    setEditingId(offer.id);
    setDriver(offer.driver ?? '');
    setSeats(typeof offer.seats === 'number' ? String(offer.seats) : '');
    setDepartFrom(offer.depart_from ?? '');
    setDepartAt(offer.depart_at ?? '');
    setNote(offer.note ?? '');
    if (offer.direction) setDirection(offer.direction);
    const parts = offer.depart_time ? rideTimeParts(offer.depart_time, timeZone) : null;
    if (parts) {
      setDayDate(parts.date);
      setTime(parts.time);
    }
    setShowForm(true);
  };

  const pickTime = () => {
    if (Platform.OS === 'ios') {
      setShowIosTime((v) => !v);
      return;
    }
    DateTimePickerAndroid.open({
      value: timeToDate(time || '12:00'),
      mode: 'time',
      onChange: (_evt, selected) => {
        if (selected) setTime(dateToTime(selected));
      },
    });
  };

  const handleSubmit = async () => {
    if (createBusy) return;
    const d = driver.trim();
    const from = departFrom.trim();
    const at = departAt.trim();
    const n = note.trim();
    const rawSeats = seats.trim() ? Number(seats.trim()) : null;
    // Clamp to a non-negative integer (mirrors web's min=0/max=99); the input
    // already strips non-digits, this is defense-in-depth so we never POST a
    // negative or fractional seat count to the backend.
    const seatsNum = rawSeats != null && Number.isFinite(rawSeats) ? Math.max(0, Math.floor(rawSeats)) : null;
    // With a festival frame the day + time become a real instant; without one the free-text "When" stays.
    const departTime = crewFestival && dayDate && time ? rideDepartIso(dayDate, time, timeZone) : null;
    // Clearing the day and time on an edit must clear the saved departure too.
    const clearsSavedTime =
      !!editingId && !!crewFestival && !dayDate && !time && !!offers.find((o) => o.id === editingId)?.depart_time;
    if (!d && !from && !at && !n && seatsNum == null && !departTime) return;
    setCreateBusy(true);
    try {
      const request = {
        driver: d || null,
        seats: seatsNum,
        departFrom: from || null,
        departAt: at || null,
        note: n || null,
        direction,
        ...(departTime ? { departTime } : {}),
        ...(!departTime && clearsSavedTime ? { departTime: null } : {}),
      };
      if (editingId) {
        await updateRideOffer(crewId, editingId, request);
        haptics.success();
      } else {
        const created = await createRideOffer(crewId, request);
        // Queued offline: the row shows "Not sent yet"; never celebrate it as sent.
        if (isPending(created)) AccessibilityInfo.announceForAccessibility(QUEUED_WRITE_MESSAGE);
        else haptics.success();
      }
      reset();
    } catch {
      // Error surfaced via the crew store.
    } finally {
      setCreateBusy(false);
    }
  };

  const handleSeat = async (offer: CrewRideOffer, action: 'take' | 'leave') => {
    if (seatBusyId === offer.id) return;
    haptics.select();
    setSeatBusyId(offer.id);
    try {
      if (action === 'take') await takeRideSeat(crewId, offer.id, currentUserId);
      else await leaveRideSeat(crewId, offer.id, currentUserId);
    } catch {
      // Error surfaced via the crew store; the store rolled the seat count back.
    } finally {
      setSeatBusyId(null);
    }
  };

  const handleDelete = (offer: CrewRideOffer) => {
    haptics.tap();
    remove(offer.id, offer.driver ? `${offer.driver}'s ride` : 'the ride');
  };

  const visibleOffers = offers.filter((o) => !hiddenIds.has(o.id));
  const canCreate =
    !!driver.trim() ||
    !!departFrom.trim() ||
    !!departAt.trim() ||
    !!note.trim() ||
    !!seats.trim() ||
    !!(crewFestival && dayDate && time);

  return (
    <View style={styles.container}>
      {readOnly ? (
        <Text style={styles.fieldLabel}>{crewFormCopy.readOnly}</Text>
      ) : showForm ? (
        <View style={styles.formBox} onLayout={onFormLayout}>
          <View style={styles.formHeader}>
            <Text style={styles.formTitle}>{editingId ? 'Edit ride' : 'New ride'}</Text>
            <AppPressable
              onPress={reset}
              style={styles.iconButton}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Cancel ride form"
            >
              <Ionicons name="close" size={t.iconSize.action} color={t.colors.text.secondary} />
            </AppPressable>
          </View>
          <Text style={styles.fieldLabel}>Driver</Text>
          <TextInput
            style={[styles.input, focusedField === 'driver' && styles.inputFocused]}
            placeholder={crewFormCopy.ride.driverPlaceholder}
            placeholderTextColor={t.colors.text.placeholder}
            value={driver}
            onChangeText={setDriver}
            maxLength={100}
            onFocus={() => setFocusedField('driver')}
            onBlur={() => setFocusedField((f) => (f === 'driver' ? null : f))}
            returnKeyType="next"
            blurOnSubmit={false}
            onSubmitEditing={() => seatsRef.current?.focus()}
            accessibilityLabel="Driver"
          />
          <Text style={styles.fieldLabel} accessibilityRole="header">Direction</Text>
          <View style={styles.chipRow}>
            {DIRECTIONS.map((d) => (
              <AppPressable
                key={d.value}
                style={[styles.chip, direction === d.value && styles.chipOn]}
                onPress={() => setDirection(d.value)}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityState={{ selected: direction === d.value }}
                accessibilityLabel={d.label}
              >
                <Text style={[styles.chipText, direction === d.value && styles.chipTextOn]}>{d.label}</Text>
              </AppPressable>
            ))}
          </View>
          <Text style={styles.fieldLabel}>Open seats</Text>
          <TextInput
            ref={seatsRef}
            style={[styles.input, focusedField === 'seats' && styles.inputFocused]}
            placeholder={crewFormCopy.ride.seatsPlaceholder}
            placeholderTextColor={t.colors.text.placeholder}
            value={seats}
            onChangeText={(text) => setSeats(text.replace(/[^0-9]/g, ''))}
            keyboardType="number-pad"
            maxLength={2}
            onFocus={() => setFocusedField('seats')}
            onBlur={() => setFocusedField((f) => (f === 'seats' ? null : f))}
            accessibilityLabel="Open seats"
          />
          <Text style={styles.fieldLabel}>Leaving from</Text>
          <TextInput
            style={[styles.input, focusedField === 'from' && styles.inputFocused]}
            placeholder={crewFormCopy.ride.departFromPlaceholder}
            placeholderTextColor={t.colors.text.placeholder}
            value={departFrom}
            onChangeText={setDepartFrom}
            maxLength={200}
            onFocus={() => setFocusedField('from')}
            onBlur={() => setFocusedField((f) => (f === 'from' ? null : f))}
            returnKeyType="next"
            blurOnSubmit={false}
            onSubmitEditing={() => (atRef.current ?? noteRef.current)?.focus()}
            accessibilityLabel="Leaving from"
          />
          {crewFestival && dayOptions.length ? (
            <>
              <Text style={styles.fieldLabel} accessibilityRole="header">Day</Text>
              <View style={styles.chipRow}>
                {dayOptions.map((d) => (
                  <AppPressable
                    key={d.date}
                    style={[styles.chip, dayDate === d.date && styles.chipOn]}
                    onPress={() => {
                      // Tapping the chosen day again clears the day and its time.
                      if (dayDate === d.date) {
                        setDayDate('');
                        setTime('');
                        setShowIosTime(false);
                      } else setDayDate(d.date);
                    }}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityState={{ selected: dayDate === d.date }}
                    accessibilityLabel={`Day ${d.label}`}
                  >
                    <Text style={[styles.chipText, dayDate === d.date && styles.chipTextOn]}>{d.label}</Text>
                  </AppPressable>
                ))}
              </View>
              <Text style={styles.fieldLabel}>Time ({crewFormCopy.ride.festivalTime.toLowerCase()})</Text>
              <AppPressable
                style={styles.input}
                onPress={pickTime}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={time ? `${formatClockTime(time)}, change time` : 'Time, pick a time'}
              >
                <Text style={time ? styles.timeText : styles.timePlaceholder}>{time ? formatClockTime(time) : 'Time'}</Text>
              </AppPressable>
              {dayDate && !time ? <Text style={styles.fieldLabel}>Add a time to save the day, or tap the day again to clear it.</Text> : null}
              {Platform.OS === 'ios' && showIosTime ? (
                <DateTimePicker
                  value={timeToDate(time || '12:00')}
                  mode="time"
                  display="spinner"
                  onChange={(_evt, selected) => {
                    if (selected) setTime(dateToTime(selected));
                  }}
                  themeVariant={pickerTheme}
                  textColor={t.colors.text.primary}
                />
              ) : null}
            </>
          ) : (
            <>
            <Text style={styles.fieldLabel}>When</Text>
            <TextInput
              ref={atRef}
              style={[styles.input, focusedField === 'at' && styles.inputFocused]}
              placeholder={crewFormCopy.ride.whenPlaceholder}
              placeholderTextColor={t.colors.text.placeholder}
              value={departAt}
              onChangeText={setDepartAt}
              maxLength={100}
              onFocus={() => setFocusedField('at')}
              onBlur={() => setFocusedField((f) => (f === 'at' ? null : f))}
              returnKeyType="next"
              blurOnSubmit={false}
              onSubmitEditing={() => noteRef.current?.focus()}
              accessibilityLabel="Depart time"
            />
            </>
          )}
          <Text style={styles.fieldLabel}>Note</Text>
          <TextInput
            ref={noteRef}
            style={[styles.input, focusedField === 'note' && styles.inputFocused]}
            placeholder={crewFormCopy.ride.notePlaceholder}
            placeholderTextColor={t.colors.text.placeholder}
            value={note}
            onChangeText={setNote}
            maxLength={500}
            onFocus={() => setFocusedField('note')}
            onBlur={() => setFocusedField((f) => (f === 'note' ? null : f))}
            returnKeyType="done"
            onSubmitEditing={handleSubmit}
            accessibilityLabel="Note"
          />
          <Button
            label={editingId ? 'Save ride' : 'Post ride'}
            loading={createBusy}
            loadingLabel={editingId ? 'Saving…' : 'Posting…'}
            disabled={!canCreate}
            onPress={handleSubmit}
            accessibilityLabel={editingId ? 'Save ride' : 'Post ride'}
          />
          {!canCreate ? <Text style={styles.fieldLabel}>{crewFormCopy.ride.needsOneField}</Text> : null}
        </View>
      ) : (
        <AppPressable
          style={styles.toggle}
          onPress={openCreate}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Post a ride"
        >
          <Ionicons name="car-outline" size={t.iconSize.sm} color={t.colors.accent.aqua} />
          <Text style={styles.toggleText}>Post a ride</Text>
          <Ionicons name="add" size={t.iconSize.sm} color={t.colors.accent.aqua} />
        </AppPressable>
      )}

      {visibleOffers.length === 0 && status !== 'loaded' ? (
        <CrewSectionPlaceholder
          status={status}
          noun="rides"
          onRetry={() => void loadRides(crewId).catch(() => {})}
        />
      ) : visibleOffers.length === 0 ? (
        <EmptyState
          illustration="emptyList"
          title="No rides yet"
          message="Offer a ride so the crew can take a seat."
        />
      ) : (
        visibleOffers.map((offer, idx) => {
          // A queued create has no server id yet, so it cannot be removed.
          const canRemove = !readOnly && !isPending(offer) && (offer.created_by === currentUserId || isOwner);
          const title = offer.driver || 'Ride offer';
          const canEdit = !readOnly && !isPending(offer) && (offer.created_by === currentUserId || isOwner);
          const seatAction = isPending(offer) || readOnly ? 'none' : rideSeatAction(offer, currentUserId);
          const directionLabel = rideDirectionLabel(offer.direction);
          const passengers = ridePassengersLine(offer, members, currentUserId);
          const meta = [rideTimeLabel(offer, timeZone), rideSeatsLine(offer), offer.depart_from]
            .filter(Boolean)
            .join(' · ');
          // R22 staggered reveal — shared stagger step and cap; reduce-motion safe.
          const entering = reduceMotion ? undefined : FadeInDown.delay(staggerDelay(idx)).duration(motionDuration.med);
          return (
            <Animated.View key={offer.id} entering={entering} style={styles.itemRow}>
              <View style={styles.iconBadge}>
                <Ionicons name="car" size={t.iconSize.sm} color={t.colors.accent.aqua} />
              </View>
              <View style={styles.itemBody}>
                <Text style={styles.itemLabel} numberOfLines={2}>
                  {title}
                </Text>
                {directionLabel ? <Text style={styles.directionChip}>{directionLabel}</Text> : null}
                {meta ? (
                  <Text style={styles.itemMeta} numberOfLines={2}>
                    {meta}
                  </Text>
                ) : null}
                {passengers ? (
                  <Text style={styles.itemMeta} numberOfLines={2}>
                    {passengers}
                  </Text>
                ) : null}
                {offer.note ? (
                  <Text style={styles.itemNote} numberOfLines={2}>
                    {offer.note}
                  </Text>
                ) : null}
                {seatAction === 'take' || seatAction === 'leave' || seatAction === 'full' ? (
                  <AppPressable
                    onPress={() => seatAction !== 'full' && handleSeat(offer, seatAction)}
                    disabled={seatAction === 'full' || seatBusyId === offer.id}
                    style={styles.seatButton}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: seatAction === 'full' }}
                    accessibilityLabel={
                      seatAction === 'take'
                        ? `Take a seat: ${title}`
                        : seatAction === 'leave'
                          ? `Leave ride: ${title}`
                          : `Full: ${title}`
                    }
                  >
                    <Text style={seatAction === 'full' ? styles.actionTextMuted : styles.actionText}>
                      {seatAction === 'take' ? 'Take a seat' : seatAction === 'leave' ? 'Leave ride' : 'Full'}
                    </Text>
                  </AppPressable>
                ) : null}
                <CrewSyncMarker item={offer} />
              </View>
              {canEdit ? (
                <AppPressable
                  onPress={() => openEdit(offer)}
                  style={styles.iconButton}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel={`Edit ride: ${title}`}
                >
                  <Ionicons name="create-outline" size={t.iconSize.sm} color={t.colors.text.secondary} />
                </AppPressable>
              ) : null}
              {canRemove ? (
                <AppPressable
                  onPress={() => handleDelete(offer)}
                  style={styles.iconButton}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ride: ${title}`}
                >
                  <Ionicons name="trash-outline" size={t.iconSize.sm} color={t.colors.text.danger} />
                </AppPressable>
              ) : null}
            </Animated.View>
          );
        })
      )}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  container: {
    gap: t.spacing[3],
  },
  toggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.secondary,
  },
  toggleText: {
    ...typeStyle('label'),
    color: t.colors.text.primary,
    flex: 1,
  },
  formBox: {
    gap: t.spacing[2],
    padding: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.secondary,
  },
  formHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  formTitle: {
    ...typeStyle('label'),
    color: t.colors.text.primary,
    flex: 1,
  },
  input: {
    backgroundColor: t.colors.bg.input,
    borderWidth: 1,
    borderColor: t.colors.border.input,
    borderRadius: t.radii.default,
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[3],
    ...typeStyle('body'),
    color: t.colors.text.primary,
  },
  inputFocused: {
    borderColor: t.colors.accent.aqua,
    backgroundColor: t.colors.ring.aqua,
  },
  iconButton: {
    padding: t.spacing[1],
    // WCAG 2.5.5 / Apple HIG >=44pt touch target for these small (16-18px)
    // icon-only controls — padding alone can't reach it.
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: t.spacing[2],
    padding: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.light,
    backgroundColor: t.colors.bg.secondary,
  },
  iconBadge: {
    width: 24,
    height: 24,
    borderRadius: t.radii.sm,
    borderWidth: 1,
    borderColor: t.colors.accent.aqua,
    backgroundColor: t.colors.ring.aqua,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemBody: {
    flex: 1,
    minWidth: 0,
  },
  itemLabel: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
  },
  itemMeta: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  itemNote: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
  fieldLabel: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: t.spacing[2],
  },
  chip: {
    minHeight: 44,
    paddingHorizontal: t.spacing[4],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.input,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipOn: {
    borderColor: t.colors.accent.aqua,
    backgroundColor: t.colors.ring.aqua,
  },
  chipText: {
    ...typeStyle('label'),
    color: t.colors.text.secondary,
  },
  chipTextOn: {
    color: t.colors.accent.aqua,
  },
  timeText: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
  },
  timePlaceholder: {
    ...typeStyle('body'),
    color: t.colors.text.placeholder,
  },
  directionChip: {
    ...typeStyle('caption'),
    color: t.colors.accent.aqua,
  },
  seatButton: {
    minHeight: 44,
    alignSelf: 'flex-start',
    justifyContent: 'center',
  },
  actionText: {
    ...typeStyle('label'),
    color: t.colors.accent.aqua,
  },
  actionTextMuted: {
    ...typeStyle('label'),
    color: t.colors.text.secondary,
  },
}));
