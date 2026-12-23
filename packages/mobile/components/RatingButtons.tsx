import { useCallback, useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, View, Text } from 'react-native';
import AppPressable from './AppPressable';
import TextField from './TextField';
import { Ionicons } from '@expo/vector-icons';
import { clearSetRating, fetchFestivalRatings, mapErrorToUserMessage, rateSet } from '@festie/shared/services';
import { RATING_SCALE_DATA, ratingCaption } from '@festie/shared/constants';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../hooks/useTokens';
import { useHaptics } from '../hooks/useHaptics';
import { inkOnFill } from '../lib/inkOnFill';
import PressableScale from './PressableScale';
import SetRatingSummary from './SetRatingSummary';

/**
 * Mobile-specific icon map paired with the shared rating scale data. The pure
 * data (value, label, order) comes from RATING_SCALE_DATA; this adds Ionicons
 * names which are mobile-only. Web uses Lucide icons (see lib/ratingIcon.tsx).
 */
const ICON_FOR_RATING: Record<number, keyof typeof Ionicons.glyphMap> = {
  5: 'flame',
  4: 'happy',
  3: 'thumbs-up',
  2: 'remove',
  1: 'thumbs-down',
};

/** Merged RATING_SCALE_DATA + platform icon, rendered low to high so the row fills left to right. */
const RATINGS = RATING_SCALE_DATA.map((r) => ({
  n: r.value,
  icon: ICON_FOR_RATING[r.value]!,
  label: r.label,
}));

interface RatingButtonsProps {
  /** The set being rated. */
  setId: string;
  /** Festival id — used to fetch existing ratings on mount. */
  festivalId: string;
  /** Called after a rating is saved (not after a clear). */
  onRated?: (rating: number) => void;
  /** Called after a saved rating is cleared. */
  onCleared?: () => void;
  /** Show the one-line memory field once a rating exists. Default true. */
  showMemory?: boolean;
  /** Seed the existing rating and note, and skip the per-instance GET. For lists that already hold them. */
  initial?: { rating: number | null; note: string | null };
  /** Hide the crowd and crew rating lines (a list row would otherwise fetch them per row). */
  compact?: boolean;
  /** Print the caption under the meter. A list prints it once for the page and passes false. */
  showCaption?: boolean;
  /** The artist, when a list shows many rows, so each group names its row. */
  name?: string;
  /** Print "Rate this set" (or "Rate <name>") above the meter. Pass false when the row already names the set. Default true. */
  showHeading?: boolean;
}

const MEMORY_MAX = 140;

/**
 * Mobile rating primitive — 5 emoji buttons in a row. Mirrors the web
 * RatingButtons behavior: tapping a rating upserts it (POST /ratings/:setId),
 * re-tapping the active rating removes it (DELETE /ratings/:setId). It goes
 * through the shared rateSet / clearSetRating / fetchFestivalRatings services,
 * so offline taps queue under a rate-<setId> clientId and collapse into one
 * replayed call. Mobile has no react-query, so the local useState is
 * optimistic and rolls back on error. Pass `initial` to skip the GET and
 * `compact` to hide the crowd/crew summary when rendering many rows.
 */
export default function RatingButtons({ setId, festivalId, onRated, onCleared, showMemory = true, initial, compact = false, showCaption = true, name, showHeading = true }: RatingButtonsProps) {
  const styles = useStyles();
  const t = useTokens();
  // Aqua is dark on Daylight, so the ink on the selected step flips to white there.
  const activeInk = inkOnFill(t.colors.accent.aqua, t.colors.text.onAccent, t.colors.text.onLightAccent);
  const haptics = useHaptics();
  const [current, setCurrent] = useState<number | null>(initial?.rating ?? null);
  const [busy, setBusy] = useState(false);
  // Set when an optimistic write rolls back, so the failure is VISIBLE (not just
  // a haptic, which is silent for users with haptics disabled). A rejected write
  // would otherwise fill-then-quietly-vanish with no explanation.
  const [saveError, setSaveError] = useState<string | null>(null);
  // Until the initial GET resolves we don't know if there's an existing rating,
  // so we hold the controls at a slightly reduced opacity and show "Loading…"
  // rather than flashing the "Tap to rate" hint and then a filled state.
  const [loaded, setLoaded] = useState(initial !== undefined);
  const [note, setNote] = useState(initial?.note ?? '');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [memorySaved, setMemorySaved] = useState(false);
  const [memoryBusy, setMemoryBusy] = useState(false);
  const [memoryError, setMemoryError] = useState<string | null>(null);

  // The "Saved" line shows for 3 seconds.
  useEffect(() => {
    if (!memorySaved) return;
    const id = setTimeout(() => setMemorySaved(false), 3000);
    return () => clearTimeout(id);
  }, [memorySaved]);

  // Fetch the current rating for this set on mount.
  const seeded = initial !== undefined;
  useEffect(() => {
    if (seeded) return;
    let cancelled = false;
    (async () => {
      // No festival id → nothing to fetch; just release the loading affordance
      // (kept inside the async callback so we never setState synchronously in
      // the effect body, which would trigger a cascading render).
      if (!festivalId) {
        if (!cancelled) setLoaded(true);
        return;
      }
      try {
        const ratings = await fetchFestivalRatings(festivalId);
        const found = ratings.find((r) => r.setId === setId);
        if (!cancelled) {
          setCurrent(found?.rating ?? null);
          setNote(found?.note ?? '');
        }
      } catch {
        /* No ratings available */
      } finally {
        if (!cancelled) setLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [festivalId, setId, seeded]);

  const handlePress = useCallback(
    async (n: number) => {
      if (busy) return;
      // Selection haptic on tap — parity with the priority picker and the
      // segmented control so equivalent "I chose this" controls all confirm (F18).
      haptics.select();
      setBusy(true);
      setSaveError(null);
      const prev = current;
      const removing = current === n;
      // Optimistic local update.
      const prevNote = note;
      setCurrent(removing ? null : n);
      if (removing) {
        setNote('');
        setEditing(false);
      }
      try {
        if (removing) {
          await clearSetRating(setId);
          onCleared?.();
        } else {
          await rateSet(setId, n);
          // Success notification only when COMMITTING a rating (not clearing) —
          // a small "logged it" confirmation, distinct from the per-tap select.
          haptics.success();
          onRated?.(n);
        }
      } catch (e) {
        // Roll back on failure + a warning buzz AND an explicit message;
        // mapErrorToUserMessage distinguishes offline from server/other failures.
        haptics.warning();
        setCurrent(prev);
        setNote(prevNote);
        setSaveError(mapErrorToUserMessage(e, "Couldn't save — try again."));
      } finally {
        setBusy(false);
      }
    },
    [busy, current, note, setId, haptics, onRated, onCleared],
  );

  const saveMemory = useCallback(async () => {
    if (current === null || memoryBusy) return;
    const text = draft.trim();
    setMemoryBusy(true);
    setMemoryError(null);
    try {
      await rateSet(setId, current, text);
      setNote(text);
      setEditing(false);
      setMemorySaved(true);
      AccessibilityInfo.announceForAccessibility('Memory saved');
    } catch (e) {
      setMemoryError(mapErrorToUserMessage(e, "Couldn't save — try again."));
    } finally {
      setMemoryBusy(false);
    }
  }, [current, memoryBusy, draft, setId]);

  // The human-readable label for the current rating, used in the caption + the
  // group accessibility value so the chosen rating is spoken on focus.
  const currentLabel = useMemo(() => RATINGS.find((r) => r.n === current)?.label ?? null, [current]);

  const groupLabel = name ? `Rate ${name}` : 'Rate this set';

  return (
    <View>
      {showHeading ? (
        <Text style={styles.heading} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {groupLabel}
        </Text>
      ) : null}
      <View
        style={[styles.row, !loaded && styles.rowLoading]}
        accessibilityRole="radiogroup"
        // A list says this once in its caption, not on every row.
        accessibilityHint={showCaption ? 'Choose 1 to 5; tap the active rating again to remove it' : undefined}
        // Speak the chosen rating (or "Not rated") when the group gains focus, so
        // the current value is announced without tabbing through every button.
        accessibilityValue={{ text: currentLabel ?? 'Not rated' }}
      >
        {RATINGS.map((r) => {
          const active = current === r.n;
          const filled = current !== null && r.n < current;
          return (
            <View key={r.n} style={styles.option}>
              <PressableScale
                style={[styles.button, filled && styles.buttonFilled, active && styles.buttonActive]}
                onPress={() => handlePress(r.n)}
                disabled={busy || !loaded}
                hitSlop={6}
                accessibilityRole="radio"
                // radio/checkbox roles announce on/off via `checked` (TalkBack
                // ignores `selected` for radios); keep `selected` for iOS parity (F44).
                accessibilityState={{ checked: active, selected: active, disabled: busy || !loaded }}
                accessibilityLabel={`${r.label} (${r.n} of 5)`}
              >
                <Ionicons name={r.icon} size={t.iconSize.lg} color={active ? activeInk : filled ? t.colors.accent.aqua : t.colors.text.secondary} />
              </PressableScale>
              <Text
                style={[styles.optionLabel, active && styles.captionActive]}
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                accessibilityElementsHidden
                importantForAccessibility="no"
              >
                {active || !compact ? r.label : ''}
              </Text>
            </View>
          );
        })}
      </View>
      {showCaption || saveError ? (
        <Text
          style={[
            styles.caption,
            saveError ? styles.captionError : currentLabel ? styles.captionActive : null,
          ]}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          numberOfLines={2}
          // The rollback message is the one caption state worth announcing — keep
          // the routine "Tap to rate" / "You rated this" hints hidden from a11y
          // (the radiogroup's accessibilityValue already conveys the rating).
          accessibilityElementsHidden={!saveError}
          importantForAccessibility={saveError ? 'yes' : 'no'}
          accessibilityLiveRegion={saveError ? 'polite' : 'none'}
        >
          {!loaded
            ? 'Loading…'
            : saveError
              ? saveError
              : ratingCaption(current)}
        </Text>
      ) : null}
      {showMemory && loaded && current !== null ? (
        <View style={styles.memory}>
          {editing ? (
            <>
              <TextField
                style={styles.memoryInput}
                value={draft}
                onChangeText={setDraft}
                maxLength={MEMORY_MAX}
                placeholder="What do you want to remember?"
                accessibilityLabel="Memory"
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                returnKeyType="done"
                onSubmitEditing={saveMemory}
              />
              <View style={styles.memoryActions}>
                <AppPressable
                  onPress={saveMemory}
                  disabled={memoryBusy}
                  accessibilityRole="button"
                  accessibilityLabel="Save"
                  hitSlop={8}
                  style={styles.memoryAction}
                >
                  <Text style={styles.memoryLink} maxFontSizeMultiplier={MAX_FONT_SCALE}>Save</Text>
                </AppPressable>
                <AppPressable
                  onPress={() => {
                    setEditing(false);
                    setMemoryError(null);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel"
                  hitSlop={8}
                  style={styles.memoryAction}
                >
                  <Text style={styles.memoryCancel} maxFontSizeMultiplier={MAX_FONT_SCALE}>Cancel</Text>
                </AppPressable>
              </View>
            </>
          ) : (
            <View style={styles.memoryActions}>
              {note ? (
                <Text style={styles.memoryNote} maxFontSizeMultiplier={MAX_FONT_SCALE} numberOfLines={3}>
                  {`“${note}”`}
                </Text>
              ) : null}
              <AppPressable
                onPress={() => {
                  setDraft(note);
                  setEditing(true);
                }}
                accessibilityRole="button"
                accessibilityLabel={note ? 'Edit memory' : 'Add a memory'}
                hitSlop={8}
                style={styles.memoryAction}
              >
                <Text style={styles.memoryLink} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  {note ? 'Edit' : 'Add a memory'}
                </Text>
              </AppPressable>
            </View>
          )}
          {memoryError ? (
            <Text style={styles.captionError} maxFontSizeMultiplier={MAX_FONT_SCALE} accessibilityLiveRegion="polite">
              {memoryError}
            </Text>
          ) : null}
          {memorySaved ? (
            <Text style={styles.memorySaved} maxFontSizeMultiplier={MAX_FONT_SCALE}>Saved</Text>
          ) : null}
        </View>
      ) : null}
      {compact ? null : <SetRatingSummary setId={setId} festivalId={festivalId} />}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  heading: {
    ...typeStyle('caption', 600),
    color: t.colors.text.secondary,
    marginBottom: t.spacing[2],
    textAlign: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: t.spacing[2],
  },
  rowLoading: {
    opacity: 0.55,
  },
  caption: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
    marginTop: t.spacing[2],
    textAlign: 'center',
  },
  memory: {
    marginTop: t.spacing[2],
    gap: t.spacing[1],
    alignItems: 'center',
  },
  memoryInput: {
    ...typeStyle('body'),
    alignSelf: 'stretch',
    color: t.colors.text.primary,
    borderWidth: 1,
    borderColor: t.colors.border.input,
    borderRadius: t.radii.default,
    backgroundColor: t.colors.bg.card,
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[2],
    marginBottom: 0,
  },
  memoryActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: t.spacing[3],
  },
  memoryAction: {
    minHeight: 44,
    justifyContent: 'center',
  },
  memoryNote: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
    flexShrink: 1,
  },
  memoryLink: {
    ...typeStyle('label'),
    color: t.colors.accent.aqua,
  },
  memoryCancel: {
    ...typeStyle('label'),
    color: t.colors.text.secondary,
  },
  memorySaved: {
    ...typeStyle('caption'),
    color: t.colors.accent.aqua,
  },
  captionActive: {
    color: t.colors.accent.aqua,
  },
  captionError: {
    color: t.colors.text.danger,
  },
  option: {
    width: 56,
    flexShrink: 1,
    minWidth: 44,
    alignItems: 'center',
    gap: t.spacing[1],
  },
  optionLabel: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
    textAlign: 'center',
    minHeight: 16,
  },
  button: {
    width: '100%',
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: t.radii.pill,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.card,
  },
  buttonFilled: {
    borderColor: t.colors.aquaAlpha[40],
    backgroundColor: t.colors.aquaAlpha[20],
  },
  buttonActive: {
    borderColor: t.colors.accent.aqua,
    backgroundColor: t.colors.accent.aqua,
  },
}));
