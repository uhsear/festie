import { useEffect, useMemo, useRef, useState } from 'react';
import { Text, TextInput, View, type TextInputInstance } from 'react-native';
import { useCreateCrew } from '@festie/shared/hooks';
import { useCrewStore, useFestivalStore } from '@festie/shared/stores';
import type { Crew } from '@festie/shared/types';
import { canCreateCrew, crewCapState, crewCopy, crewFestivalChoices, festivalLabel, isFestivalArchived } from '@festie/shared/utils';
import { ARCHIVE_COPY } from '@festie/shared/constants';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../hooks/useTokens';
import { useHaptics } from '../hooks/useHaptics';
import Button from './Button';
import AppPressable from './AppPressable';
import FestivalChoiceSheet from './FestivalChoiceSheet';
import LiveText from './LiveText';

interface CreateCrewFormProps {
  onCreated?: (crew: Crew) => void;
  /** Focus the name field when this turns true (the intro's "Start a crew" route). */
  autoFocus?: boolean;
}

/** Create-a-crew form. A crew belongs to one festival, so the festival is chosen here, not assumed. */
export default function CreateCrewForm({ onCreated, autoFocus }: CreateCrewFormProps) {
  const t = useTokens();
  const styles = useStyles();
  const haptics = useHaptics();
  const createCrew = useCreateCrew();

  const festivals = useFestivalStore((s) => s.festivals);
  const currentFestival = useFestivalStore((s) => s.currentFestival);
  const loadFestivals = useFestivalStore((s) => s.loadFestivals);
  const crews = useCrewStore((s) => s.crews);

  const nameInputRef = useRef<TextInputInstance>(null);
  const [name, setName] = useState('');
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (festivals.length === 0) loadFestivals().catch(() => {});
  }, [festivals.length, loadFestivals]);

  useEffect(() => {
    if (autoFocus) nameInputRef.current?.focus();
  }, [autoFocus]);

  const choices = useMemo(
    () => crewFestivalChoices(festivals, currentFestival?.id),
    [festivals, currentFestival?.id],
  );
  // choices puts the current festival first unless it is past, as on web.
  const chosen = choices.find((f) => f.id === pickedId) ?? choices[0];
  const cap = crewCapState(crews, chosen?.id);
  const trimmed = name.trim();
  const archived = isFestivalArchived(chosen);
  const canSubmit = canCreateCrew(chosen, cap, trimmed) && !busy;
  // Cap, archive and festival reasons already show as text; only a missing name needs its own line.
  const needsName = !!chosen && !archived && !cap.atCap && !trimmed;
  const disabledReason = archived
    ? ARCHIVE_COPY.readOnly
    : cap.atCap
      ? cap.text
      : !chosen
        ? crewCopy.pickFestivalFirst
        : needsName
          ? 'Enter a crew name to create it.'
          : null;


  const submit = async () => {
    if (!chosen || !canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      const crew = await createCrew(trimmed, chosen.id);
      haptics.success();
      setName('');
      onCreated?.(crew);
    } catch {
      haptics.error();
      // The form owns this message; clear the store copy so the hub doesn't show it again above the form.
      const storeError = useCrewStore.getState().error;
      useCrewStore.getState().setError(null);
      setError(storeError ?? "Couldn't create crew. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.label} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        Crew name
      </Text>
      <TextInput
        ref={nameInputRef}
        style={styles.input}
        value={name}
        onChangeText={setName}
        placeholder="Sunset Squad"
        placeholderTextColor={t.colors.text.placeholder}
        maxLength={60}
        editable={!busy}
        returnKeyType="done"
        onSubmitEditing={submit}
        accessibilityLabel="Crew name"
      />
      {chosen ? (
        <View style={styles.festivalRow}>
          <Text style={styles.festivalText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {crewCopy.createFor(festivalLabel(chosen, festivals))}
          </Text>
          {choices.length >= 2 ? (
            <AppPressable
              onPress={() => setChoosing(true)}
              style={styles.changeButton}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Change festival"
            >
              <Text style={styles.changeText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Change
              </Text>
            </AppPressable>
          ) : null}
        </View>
      ) : (
        <Text style={styles.festivalText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {crewCopy.pickFestivalFirst}
        </Text>
      )}
      {cap.text ? (
        <LiveText kind="status" style={cap.atCap ? styles.warn : styles.helper} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {cap.text}
        </LiveText>
      ) : null}
      <Text style={styles.helper} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {crewCopy.createHelper}
      </Text>
      {archived ? (
        <LiveText kind="status" style={styles.helper} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {ARCHIVE_COPY.readOnly}
        </LiveText>
      ) : null}
      {error ? (
        <LiveText style={styles.warn} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {error}
        </LiveText>
      ) : null}
      {needsName ? (
        <Text style={styles.helper} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {disabledReason}
        </Text>
      ) : null}
      <Button
        label="Create crew"
        loading={busy}
        loadingLabel="Creating…"
        onPress={submit}
        disabled={!canSubmit}
        accessibilityHint={!canSubmit && !busy ? (disabledReason ?? undefined) : undefined}
      />
      <FestivalChoiceSheet
        visible={choosing}
        title="Choose a festival"
        options={choices.map((f) => ({ id: f.id, label: festivalLabel(f, festivals) }))}
        onSelect={(id) => {
          setPickedId(id);
          setChoosing(false);
        }}
        onClose={() => setChoosing(false)}
      />
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  container: {
    gap: t.spacing[2],
  },
  label: {
    ...typeStyle('label'),
    color: t.colors.text.primary,
  },
  input: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
    backgroundColor: t.colors.bg.input,
    borderWidth: 1,
    borderColor: t.colors.border.input,
    borderRadius: t.radii.default,
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[3],
    minHeight: 48,
  },
  festivalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  festivalText: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
    flexShrink: 1,
  },
  changeButton: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: t.spacing[2],
  },
  changeText: {
    ...typeStyle('caption'),
    color: t.colors.accent.aqua,
  },
  helper: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
  warn: {
    ...typeStyle('caption'),
    color: t.colors.text.danger,
  },
}));
