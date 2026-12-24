import { useEffect, useState } from 'react';
import { View, Text, AccessibilityInfo } from 'react-native';
import AppPressable from './AppPressable';
import { Ionicons } from '@expo/vector-icons';
import { useCrewStore } from '@festie/shared/stores';
import { formatTime, QUEUED_WRITE_MESSAGE } from '@festie/shared/utils';
import { COPY, planBLine } from '@festie/shared/constants';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import { CONCEPT_IONICON } from '../lib/conceptIcons';
import { parseHomeBaseTime } from '../lib/homeBaseTime';
import Button from './Button';
import TextField from './TextField';
import { crewFormStyles } from './crew/formStyles';

interface CrewHomeBaseProps {
  crewId: string;
  location: string | null | undefined;
  time: string | null | undefined;
  isOwner: boolean;
}

/**
 * Crew home base — the spot the crew rallies at. Mirrors web HomeBaseCard:
 * owners get an inline edit (location + optional time); non-owners see it
 * read-only; the card is hidden entirely when there is nothing to show and the
 * viewer can't edit. Reads current values from the active crew (server
 * normalizes them onto the crew object), writes via the shared updateHomeBase.
 */
export default function CrewHomeBase({ crewId, location, time, isOwner }: CrewHomeBaseProps) {
  const t = useTokens();
  const styles = useStyles();
  const updateHomeBase = useCrewStore((s) => s.updateHomeBase);

  const storedPlanB = useCrewStore((s) => (s.activeCrew?.id === crewId ? s.activeCrew.homeBasePlanB ?? '' : ''));

  const [editing, setEditing] = useState(false);
  const [loc, setLoc] = useState(location ?? '');
  const [timeValue, setTimeValue] = useState(time ?? '');
  const [planB, setPlanB] = useState(storedPlanB);
  const [saving, setSaving] = useState(false);
  const [timeError, setTimeError] = useState<string | null>(null);

  // Keep the form in sync when the crew's stored values change underneath us.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- seed the editable form drafts from the store when another member updates the home base; can't be pure derived state because the user edits these locally before saving back.
    setLoc(location ?? '');
    setTimeValue(time ?? '');
    setPlanB(storedPlanB);
  }, [location, time, storedPlanB]);

  const hasHomeBase = !!location;
  const timeDisplay = time && /^\d{2}:\d{2}$/.test(time) ? formatTime(time) : time;

  if (!hasHomeBase && !isOwner) return null;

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

  if (editing) {
    return (
      <View style={styles.editBox}>
        <View style={styles.editHeader}>
          <Ionicons name={CONCEPT_IONICON.homeBase} size={t.iconSize.sm} color={t.colors.accent.aqua} />
          <Text style={styles.editTitle}>{COPY.homeBase.set}</Text>
          <AppPressable
            onPress={() => setEditing(false)}
            style={styles.iconButton}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Cancel editing Home Base"
          >
            <Ionicons name="close" size={t.iconSize.action} color={t.colors.text.secondary} />
          </AppPressable>
        </View>
        <Text style={styles.hint}>{COPY.homeBase.hint}</Text>
        <TextField
          style={styles.fieldFlush}
          placeholder="Where should the crew meet?"
          value={loc}
          onChangeText={setLoc}
          maxLength={200}
          accessibilityLabel="Home Base location"
        />
        <TextField
          style={styles.fieldFlush}
          placeholder="Time (optional, e.g. 6:00 PM)"
          value={timeValue}
          onChangeText={(v) => {
            setTimeValue(v);
            setTimeError(null);
          }}
          maxLength={100}
          returnKeyType="done"
          onSubmitEditing={handleSave}
          accessibilityLabel="Home Base time"
        />
        <TextField
          style={styles.fieldFlush}
          placeholder={COPY.homeBase.planBPlaceholder}
          value={planB}
          onChangeText={setPlanB}
          maxLength={140}
          returnKeyType="done"
          onSubmitEditing={handleSave}
          accessibilityLabel={COPY.homeBase.planBLabel}
        />
        {timeError ? (
          <Text style={styles.errorText} accessibilityRole="alert">
            {timeError}
          </Text>
        ) : null}
        <Button
          label="Save"
          loading={saving}
          loadingLabel="Saving…"
          disabled={!loc.trim()}
          onPress={handleSave}
          accessibilityLabel="Save Home Base"
        />
        {hasHomeBase ? (
          <Button variant="ghost" label="Remove Home Base" onPress={handleRemove} accessibilityLabel="Remove Home Base" />
        ) : null}
      </View>
    );
  }

  if (!hasHomeBase) {
    // The same row as 'Add a shared photo album', which stands under it.
    return (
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
    <AppPressable
      style={styles.card}
      onPress={() => setEditing(true)}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={`Home Base ${location}${timeDisplay ? ` at ${timeDisplay}` : ''}`}
    >
      {body}
    </AppPressable>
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
  errorText: {
    ...typeStyle('caption'),
    color: t.colors.text.danger,
  },
  hint: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
  editBox: {
    gap: t.spacing[2],
    padding: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.accent.aqua,
    backgroundColor: t.colors.bg.secondary,
  },
  editHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  editTitle: {
    ...typeStyle('label'),
    color: t.colors.text.primary,
    flex: 1,
  },
}));
