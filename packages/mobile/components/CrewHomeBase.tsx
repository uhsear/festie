import { useEffect, useRef, useState } from 'react';
import { View, Text, AccessibilityInfo, type TextInputInstance } from 'react-native';
import AppPressable from './AppPressable';
import { Ionicons } from '@expo/vector-icons';
import { useCrewStore } from '@festie/shared/stores';
import { useFestivalEnded } from '@festie/shared/hooks';
import { formatTime, QUEUED_WRITE_MESSAGE } from '@festie/shared/utils';
import { COPY, planBLine } from '@festie/shared/constants';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import { parseHomeBaseTime } from '../lib/homeBaseTime';
import { CONCEPT_IONICON } from '../lib/conceptIcons';
import Button from './Button';
import TextField from './TextField';
import CrewFormSheet from './crew/CrewFormSheet';
import { crewFormStyles } from './crew/formStyles';

interface CrewHomeBaseProps {
  crewId: string;
  location: string | null | undefined;
  time: string | null | undefined;
  isOwner: boolean;
}

/**
 * Crew home base — the spot the crew rallies at. Mirrors web HomeBaseCard:
 * owners edit it in a sheet (location, optional time and Plan B); non-owners see it
 * read-only; the card is hidden entirely when there is nothing to show and the
 * viewer can't edit. Reads current values from the active crew (server
 * normalizes them onto the crew object), writes via the shared updateHomeBase.
 */
export default function CrewHomeBase({ crewId, location, time, isOwner }: CrewHomeBaseProps) {
  const t = useTokens();
  const styles = useStyles();
  const updateHomeBase = useCrewStore((s) => s.updateHomeBase);

  // After the festival an owner can still correct a Home Base, but the empty card has nothing to offer.
  const ended = useFestivalEnded(useCrewStore((s) => s.activeCrew));
  const storedPlanB = useCrewStore((s) => (s.activeCrew?.id === crewId ? s.activeCrew.homeBasePlanB ?? '' : ''));

  const [editing, setEditing] = useState(false);
  const [loc, setLoc] = useState(location ?? '');
  const [timeValue, setTimeValue] = useState(time ?? '');
  const [planB, setPlanB] = useState(storedPlanB);
  const [saving, setSaving] = useState(false);
  const [timeError, setTimeError] = useState<string | null>(null);
  const timeRef = useRef<TextInputInstance>(null);
  const planBRef = useRef<TextInputInstance>(null);

  // Keep the form in sync when the crew's stored values change underneath us.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- seed the editable form drafts from the store when another member updates the home base; can't be pure derived state because the user edits these locally before saving back.
    setLoc(location ?? '');
    setTimeValue(time ?? '');
    setPlanB(storedPlanB);
  }, [location, time, storedPlanB]);

  const hasHomeBase = !!location;
  const timeDisplay = time && /^\d{2}:\d{2}$/.test(time) ? formatTime(time) : time;

  if (!hasHomeBase && (!isOwner || ended)) return null;

  const handleSave = async () => {
    const trimmed = loc.trim();
    if (!trimmed || saving) return;
    const parsedTime = timeValue.trim() ? parseHomeBaseTime(timeValue) : null;
    if (timeValue.trim() && !parsedTime) {
      setTimeError('Use a time like 6:00 PM');
      return;
    }
    setTimeError(null);
    setSaving(true);
    try {
      const outcome = await updateHomeBase(crewId, {
        location: trimmed,
        time: parsedTime,
        planB: planB.trim() || null,
      });
      if (outcome === 'queued') AccessibilityInfo.announceForAccessibility(QUEUED_WRITE_MESSAGE);
      setEditing(false);
    } catch {
      // Error is surfaced via the crew store.
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async () => {
    if (saving) return;
    setTimeError(null);
    setSaving(true);
    try {
      const outcome = await updateHomeBase(crewId, { location: null, time: null, planB: null });
      if (outcome === 'queued') AccessibilityInfo.announceForAccessibility(QUEUED_WRITE_MESSAGE);
      setEditing(false);
    } catch {
      // Error is surfaced via the crew store.
    } finally {
      setSaving(false);
    }
  };

  const formSheet = (
    <CrewFormSheet
      visible={editing}
      title={hasHomeBase ? COPY.homeBase.edit : COPY.homeBase.set}
      onClose={() => {
        // The error of a failed save shows in this sheet.
        if (!saving) setEditing(false);
      }}
      footer={
        <Button
          label="Save"
          loading={saving}
          loadingLabel="Saving…"
          disabled={!loc.trim()}
          onPress={handleSave}
          accessibilityLabel="Save Home Base"
        />
      }
    >
      <TextField
        style={styles.fieldFlush}
        placeholder="Where should the crew meet?"
        value={loc}
        onChangeText={setLoc}
        maxLength={200}
        returnKeyType="next"
        blurOnSubmit={false}
        onSubmitEditing={() => timeRef.current?.focus()}
        accessibilityLabel="Home Base location"
      />
      <TextField
        inputRef={timeRef}
        style={styles.fieldFlush}
        placeholder="Time (optional, e.g. 6:00 PM)"
        value={timeValue}
        onChangeText={(v) => {
          setTimeValue(v);
          setTimeError(null);
        }}
        maxLength={100}
        returnKeyType="next"
        blurOnSubmit={false}
        onSubmitEditing={() => planBRef.current?.focus()}
        error={timeError ?? undefined}
        accessibilityLabel="Home Base time"
      />
      <TextField
        inputRef={planBRef}
        style={styles.fieldFlush}
        placeholder={COPY.homeBase.planBPlaceholder}
        value={planB}
        onChangeText={setPlanB}
        maxLength={140}
        returnKeyType="done"
        onSubmitEditing={handleSave}
        accessibilityLabel={COPY.homeBase.planBLabel}
      />
      {hasHomeBase ? (
        <Button variant="ghost" label="Remove Home Base" onPress={handleRemove} accessibilityLabel="Remove Home Base" />
      ) : null}
    </CrewFormSheet>
  );

  if (!hasHomeBase) {
    // The same row as 'Add a shared photo album', which stands under it.
    return (
      <>
        <AppPressable
          style={styles.addRow}
          onPress={() => setEditing(true)}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={COPY.homeBase.set}
        >
          <View style={styles.rowIcon} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Ionicons name={CONCEPT_IONICON.homeBase} size={t.iconSize.md} color={t.colors.accent.aqua} />
          </View>
          <Text style={styles.editTitle}>{COPY.homeBase.set}</Text>
          <Ionicons name="add" size={t.iconSize.sm} color={t.colors.accent.aqua} />
        </AppPressable>
        {formSheet}
      </>
    );
  }

  const body = (
    <>
      <Ionicons name="location" size={t.iconSize.sm} color={t.colors.accent.aqua} />
      <View style={styles.cardInfo}>
        <View style={styles.cardRow}>
          <Text style={styles.cardLocation} numberOfLines={3}>
            {location}
          </Text>
          {timeDisplay ? <Text style={styles.cardTime}>{timeDisplay}</Text> : null}
        </View>
        {storedPlanB ? <Text style={styles.hint}>{planBLine(storedPlanB)}</Text> : null}
        <Text style={styles.hint}>{COPY.homeBase.hint}</Text>
      </View>
      {isOwner ? <Ionicons name="pencil-outline" size={t.iconSize.compact} color={t.colors.text.secondary} /> : null}
    </>
  );

  if (!isOwner) {
    return (
      <View
        style={styles.card}
        accessible
        accessibilityRole="text"
        accessibilityLabel={`Home Base ${location}${timeDisplay ? ` at ${timeDisplay}` : ''}`}
      >
        {body}
      </View>
    );
  }

  return (
    <>
      <AppPressable
        style={styles.card}
        onPress={() => setEditing(true)}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel={`Home Base ${location}${timeDisplay ? ` at ${timeDisplay}` : ''}`}
      >
        {body}
      </AppPressable>
      {formSheet}
    </>
  );
}

const useStyles = makeStyles((t) => ({
  ...crewFormStyles(t),
  addRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
    padding: t.spacing[3],
    minHeight: 56,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.secondary,
  },
  rowIcon: { width: 28, alignItems: 'center' },
  editTitle: {
    ...typeStyle('label'),
    color: t.colors.text.primary,
    flex: 1,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.accent.aqua,
    backgroundColor: t.colors.bg.secondary,
  },
  cardInfo: {
    flex: 1,
  },
  cardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  cardLocation: {
    ...typeStyle('label'),
    color: t.colors.text.primary,
    flexShrink: 1,
  },
  cardTime: {
    ...typeStyle('caption'),
    color: t.colors.accent.aqua,
  },
  hint: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
}));
