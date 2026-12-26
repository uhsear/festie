import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, View, Text } from 'react-native';
import Button from './Button';
import TextField from './TextField';
import { clearSetRating, fetchFestivalRatings, lastKnownRating, mapErrorToUserMessage, rateSet } from '@festie/shared/services';
import { RATING_SCALE_DATA, ratingCaption } from '@festie/shared/constants';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../hooks/useTokens';
import { useHaptics } from '../hooks/useHaptics';
import { useRepeatPress } from '../hooks/usePickPop';
import { RATING_SIGN } from '../lib/ratingIcon';
import PressableScale from './PressableScale';
import SetRatingSummary from './SetRatingSummary';
import Sign from './Sign';

/** RATING_SCALE_DATA with its signs, rendered low to high so the row fills left to right. */
const RATINGS = RATING_SCALE_DATA.map((r) => ({
  n: r.value,
  sign: RATING_SIGN[r.value]!,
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
  /** Called at each press that counts, before anything is saved. */
  onChoose?: () => void;
  /** Called with the rating that stays when it was saved but the choice after it was refused. */
  onKept?: (rating: number) => void;
  /** Show the one-line memory field once a rating exists. Default true. */
  showMemory?: boolean;
  /** Seed the existing rating and note, and skip the per-instance GET. For lists that already hold them. */
  initial?: { rating: number | null; note: string | null };
  /** The ratings of the crowd and the crew under the steps. A list passes false, because it would fetch them per row. */
  showSummary?: boolean;
  /** Print the caption under the meter. A list prints it once for the page and passes false. */
  showCaption?: boolean;
  /** The artist, when a list shows many rows, so each group names its row. */
  name?: string;
  /** Print "Rate this set" (or "Rate <name>") above the meter. Pass false when the row already names the set. Default true. */
  showHeading?: boolean;
}

const MEMORY_MAX = 140;

/**
 * Mobile rating primitive: five steps in a row, the chosen one filled and the ones before it tinted. Mirrors the web
 * RatingButtons behavior: tapping a rating upserts it (POST /ratings/:setId),
 * re-tapping the active rating removes it (DELETE /ratings/:setId). It goes
 * through the shared rateSet / clearSetRating / fetchFestivalRatings services,
 * so offline taps queue under a rate-<setId> clientId and collapse into one
 * replayed call. Mobile has no react-query, so the local useState is
 * optimistic and rolls back on error. Pass `initial` to skip the GET and
 * `showSummary={false}` to hide the crowd/crew summary when rendering many rows.
 */
export default function RatingButtons({ setId, festivalId, onRated, onCleared, onChoose, onKept, showMemory = true, initial, showSummary = true, showCaption = true, name, showHeading = true }: RatingButtonsProps) {
  const styles = useStyles();
  const t = useTokens();
  const haptics = useHaptics();
  const isRepeat = useRepeatPress<number>();
  const [current, setCurrent] = useState<number | null>(initial?.rating ?? null);
  const [busy, setBusy] = useState(false);
  // The choice to save, null to remove the rating, undefined when nothing is being saved.
  const wanted = useRef<number | null>(undefined);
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
        await fetchFestivalRatings(festivalId);
      } catch {
        /* Offline: the last known rating stands in. */
      }
      if (cancelled) return;
      const known = lastKnownRating(setId);
      setCurrent(known.rating);
      setNote(known.note ?? '');
      setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [festivalId, setId, seeded]);

  const handlePress = useCallback(
    async (n: number) => {
      // The second half of a double tap would take the rating away again.
      if (isRepeat(n)) return;
      onChoose?.();
      // Selection haptic on tap — parity with the priority picker and the
      // segmented control so equivalent "I chose this" controls all confirm (F18).
      haptics.select();
      setSaveError(null);
      // One save at a time, and the last choice wins: it goes out after the one that is running.
      if (wanted.current !== undefined) {
        wanted.current = n;
        setCurrent(n);
        return;
      }
      setBusy(true);
      let prev = current;
      const removing = current === n;
      wanted.current = removing ? null : n;
      // Optimistic local update.
      const prevNote = note;
      setCurrent(wanted.current);
      if (removing) {
        setNote('');
        setEditing(false);
      }
      try {
        let saved: number | null | undefined;
        while (saved !== wanted.current) {
          saved = wanted.current;
          if (saved == null) await clearSetRating(setId, festivalId);
          else await rateSet(setId, saved, undefined, festivalId);
          prev = saved ?? null;
        }
        if (saved == null) onCleared?.();
        else onRated?.(saved);
      } catch (e) {
        // Roll back on failure + a warning buzz AND an explicit message;
        // mapErrorToUserMessage distinguishes offline from server/other failures.
        haptics.warning();
        setCurrent(prev);
        setNote(prevNote);
        setSaveError(mapErrorToUserMessage(e, "Couldn't save — try again."));
        // The choice before the refused one was saved and stays.
        if (prev !== current) {
          if (prev === null) onCleared?.();
          else onKept?.(prev);
        }
      } finally {
        wanted.current = undefined;
        setBusy(false);
      }
    },
    [current, note, setId, festivalId, haptics, isRepeat, onChoose, onRated, onKept, onCleared],
  );

  const saveMemory = useCallback(async () => {
    if (current === null || memoryBusy) return;
    const text = draft.trim();
    setMemoryBusy(true);
    setMemoryError(null);
    try {
      await rateSet(setId, current, text, festivalId);
      setNote(text);
      setEditing(false);
      setMemorySaved(true);
      AccessibilityInfo.announceForAccessibility('Memory saved');
    } catch (e) {
      setMemoryError(mapErrorToUserMessage(e, "Couldn't save — try again."));
    } finally {
      setMemoryBusy(false);
    }
  }, [current, memoryBusy, draft, setId, festivalId]);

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
            <PressableScale
              key={r.n}
              style={[styles.step, filled && styles.stepBefore, active && styles.stepActive]}
              onPress={() => handlePress(r.n)}
              disabled={!loaded}
              accessibilityRole="radio"
              // radio/checkbox roles announce on/off via `checked` (TalkBack
              // ignores `selected` for radios); keep `selected` for iOS parity (F44).
              accessibilityState={{ checked: active, selected: active, disabled: !loaded, busy }}
              accessibilityLabel={`${r.label} (${r.n} of 5)`}
            >
              <Sign
                name={r.sign}
                size={t.iconSize.md}
                color={active ? t.colors.text.onLightAccent : filled ? t.colors.text.chosen : t.colors.text.secondary}
              />
              <Text
                style={[styles.optionLabel, filled && styles.labelBefore, active && styles.labelActive]}
                maxFontSizeMultiplier={MAX_FONT_SCALE}
              >
                {r.label}
              </Text>
            </PressableScale>
          );
        })}
      </View>
      {showCaption || saveError ? (
        <Text
          style={[
            styles.caption,
            saveError ? styles.captionError : currentLabel ? styles.captionRated : null,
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
                <Button label="Save" onPress={saveMemory} disabled={memoryBusy} style={styles.memoryAction} />
                <Button
                  label="Cancel"
                  variant="quiet"
                  onPress={() => {
                    setEditing(false);
                    setMemoryError(null);
                  }}
                  style={styles.memoryAction}
                />
              </View>
            </>
          ) : (
            <View style={styles.memoryActions}>
              {note ? (
                <Text style={styles.memoryNote} maxFontSizeMultiplier={MAX_FONT_SCALE} numberOfLines={3}>
                  {`“${note}”`}
                </Text>
              ) : null}
              <Button
                label={note ? 'Edit' : 'Add a memory'}
                variant="quiet"
                onPress={() => {
                  setDraft(note);
                  setEditing(true);
                }}
                accessibilityLabel={note ? 'Edit memory' : 'Add a memory'}
                style={styles.memoryAction}
              />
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
      {showSummary ? <SetRatingSummary setId={setId} festivalId={festivalId} /> : null}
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
    alignSelf: 'center',
    width: '100%',
    maxWidth: 360,
    gap: t.spacing[2],
  },
  rowLoading: {
    opacity: 0.55,
  },
  caption: {
    ...typeStyle('label', 400, { brandFace: true }),
    color: t.colors.text.secondary,
    marginTop: t.spacing[2],
    textAlign: 'center',
  },
  memory: {
    marginTop: t.spacing[2],
    gap: t.spacing[1],
    alignItems: 'center',
  },
  memoryInput: {
    alignSelf: 'stretch',
    borderColor: t.colors.border.input,
    marginBottom: t.spacing[1],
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
  },
  memoryNote: {
    ...typeStyle('label', 400, { brandFace: true }),
    color: t.colors.text.secondary,
    flexShrink: 1,
  },
  memorySaved: {
    ...typeStyle('caption'),
    color: t.colors.accent.aqua,
  },
  captionRated: {
    color: t.colors.text.primary,
  },
  captionError: {
    color: t.colors.text.danger,
  },
  // At least 44 wide on a phone of 320, and 60 high.
  step: {
    flex: 1,
    minWidth: 44,
    minHeight: 60,
    paddingVertical: t.spacing[1],
    alignItems: 'center',
    justifyContent: 'center',
    gap: t.spacing[1],
    borderRadius: t.radii.default,
    backgroundColor: t.colors.overlay[3],
  },
  stepBefore: {
    backgroundColor: t.colors.bg.chosen,
  },
  stepActive: {
    backgroundColor: t.colors.accent.aqua,
  },
  optionLabel: {
    ...typeStyle('caption', 600),
    color: t.colors.text.secondary,
    textAlign: 'center',
    minHeight: 16,
  },
  labelBefore: {
    color: t.colors.text.chosen,
  },
  labelActive: {
    ...typeStyle('caption', 700),
    color: t.colors.text.onLightAccent,
  },
}));
