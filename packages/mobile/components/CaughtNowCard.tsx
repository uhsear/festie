import { useCallback, useMemo, useState } from 'react';
import { AccessibilityInfo, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { fetchWrap, markCaught } from '@festie/shared/services';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';
import { selectMyPicks, useAuthStore, useFestivalDataStore } from '@festie/shared/stores';
import type { FestivalSet, WrapResponse } from '@festie/shared/types';
import { applyCaughtMark, artistDisplayName, catchableMeta, caughtFor, selectCatchable } from '@festie/shared/utils';
import PressableScale from './PressableScale';
import { useHaptics } from '../hooks/useHaptics';
import { makeStyles, typeStyle, useLargeText, useTokens, MAX_FONT_SCALE } from '../hooks/useTokens';
import ArtistName from './ArtistName';

interface Props {
  festivalId: string;
  nowMs: number;
  timeZone?: string;
  getStageName: (stageId: string) => string | undefined;
  b2bSeparator?: string;
}

const SAVE_ERROR = "Couldn't save that. Try again.";

/**
 * Now & Next card: up to 3 picks that are playing or ended in the last 2 hours,
 * each with a one-tap "Caught it" toggle. Marks go through markCaught, so they
 * queue offline. Caught state is read from the Wrap data; a failed fetch shows a
 * retry line; toggles stay usable so marks still queue offline.
 */
export default function CaughtNowCard({ festivalId, nowMs, timeZone, getStageName, b2bSeparator }: Props) {
  const styles = useStyles();
  const t = useTokens();
  const haptics = useHaptics();
  const largeText = useLargeText();
  const user = useAuthStore((s) => s.user);
  const sets = useFestivalDataStore((s) => s.sets) as FestivalSet[];
  const days = useFestivalDataStore((s) => s.days);
  const picks = useFestivalDataStore(selectMyPicks) ?? undefined;
  const [data, setData] = useState<WrapResponse>();
  const [overlay, setOverlay] = useState<ReadonlyMap<string, boolean | null>>(new Map());
  const [error, setError] = useState(false);
  const [check, setCheck] = useState<'pending' | 'done' | 'failed'>('pending');

  const items = useMemo(
    () => (user ? selectCatchable({ sets, days, picks, nowMs, timeZone }) : []),
    [user, sets, days, picks, nowMs, timeZone],
  );
  const hasItems = items.length > 0;
  const itemIds = items.map((i) => i.set.id).join(',');

  const loadMarks = useCallback(
    (isCancelled: () => boolean = () => false) => {
      setCheck('pending');
      fetchWrap(festivalId)
        .then((res) => {
          if (isCancelled()) return;
          setData(res);
          setCheck('done');
        })
        .catch(() => !isCancelled() && setCheck('failed'));
    },
    [festivalId],
  );

  useFocusEffect(
    useCallback(() => {
      if (!itemIds) return;
      let cancelled = false;
      loadMarks(() => cancelled);
      return () => {
        cancelled = true;
      };
    }, [itemIds, loadMarks]),
  );

  if (!user || !hasItems) return null;

  const toggle = (setId: string, artist: string) => {
    const previous = overlay.has(setId) ? overlay.get(setId) : undefined;
    const prevShown = caughtFor(data, overlay, setId);
    const next = prevShown === true ? null : true;
    haptics.select();
    setError(false);
    setOverlay((m) => new Map(m).set(setId, next));
    setData((w) => w && applyCaughtMark(w, setId, next));
    AccessibilityInfo.announceForAccessibility(next ? `Marked ${artist} as caught` : `Removed caught mark for ${artist}`);
    markCaught(setId, next, user.id).catch(() => {
      setOverlay((m) => {
        const copy = new Map(m);
        if (previous === undefined) copy.delete(setId);
        else copy.set(setId, previous);
        return copy;
      });
      setData((w) => w && applyCaughtMark(w, setId, prevShown));
      // The error stays until the next toggle so a screen-reader user can reach it.
      setError(true);
      AccessibilityInfo.announceForAccessibility(`Couldn't save ${artist}. ${next ? 'Mark removed' : 'Mark restored'}`);
    });
  };

  return (
    <View style={styles.card}>
      <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}>
        Did you catch it?
      </Text>
      {items.map((item) => {
        const artist = artistDisplayName(item.set, b2bSeparator);
        const selected = caughtFor(data, overlay, item.set.id) === true;
        return (
          <View key={item.set.id} style={[styles.row, largeText && styles.rowStacked]}>
            <View style={styles.text}>
              <ArtistName set={item.set} separator={b2bSeparator} textStyle={styles.artist} numberOfLines={2} />
              <Text style={styles.meta} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {catchableMeta(item, nowMs, item.set.stageId ? getStageName(item.set.stageId) : null)}
              </Text>
            </View>
            <PressableScale
              accessibilityRole="togglebutton"
              accessibilityLabel={`Caught it, ${artist}`}
              accessibilityState={{ checked: selected, disabled: check === 'pending' }}
              disabled={check === 'pending'}
              hitSlop={8}
              onPress={() => toggle(item.set.id, artist)}
              style={[styles.button, selected && styles.buttonOn, check === 'pending' && styles.buttonPending]}
            >
              {selected ? <Ionicons name="checkmark" size={t.iconSize.sm} color={t.colors.accent.aqua} /> : null}
              <Text
                style={[styles.buttonLabel, selected && styles.buttonLabelOn]}
                maxFontSizeMultiplier={MAX_FONT_SCALE}
              >
                {selected ? 'Caught' : 'Caught it'}
              </Text>
            </PressableScale>
          </View>
        );
      })}
      {check === 'failed' ? (
        <View style={styles.checkFailed} accessibilityLiveRegion="polite">
          <Text style={styles.checkFailedText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            Couldn't check your marks.
          </Text>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={`${RETRY_LABEL} checking your marks`}
            hitSlop={8}
            onPress={() => loadMarks()}
            style={styles.retry}
          >
            <Text style={styles.retryLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {RETRY_LABEL}
            </Text>
          </PressableScale>
        </View>
      ) : null}
      {error ? (
        <Text style={styles.error} accessibilityLiveRegion="polite" maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {SAVE_ERROR}
        </Text>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  card: {
    gap: t.spacing[3],
    padding: t.spacing[4],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.secondary,
  },
  title: {
    ...typeStyle('heading'),
    color: t.colors.text.primary,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
  },
  rowStacked: {
    flexDirection: 'column',
    alignItems: 'flex-start',
  },
  text: {
    flex: 1,
    minWidth: 0,
  },
  artist: {
    ...typeStyle('body', 600),
    color: t.colors.text.primary,
  },
  meta: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: t.spacing[1],
    minHeight: 44,
    paddingHorizontal: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
  },
  buttonPending: { opacity: 0.6 },
  checkFailed: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: t.spacing[3] },
  checkFailedText: { ...typeStyle('caption'), color: t.colors.text.secondary },
  retry: { minHeight: 44, justifyContent: 'center' },
  retryLabel: { ...typeStyle('caption', 600), color: t.colors.accent.aqua },
  buttonOn: {
    borderColor: t.colors.accent.aqua,
  },
  buttonLabel: {
    ...typeStyle('body', 600),
    color: t.colors.text.primary,
  },
  buttonLabelOn: {
    color: t.colors.accent.aqua,
  },
  error: {
    ...typeStyle('caption'),
    color: t.colors.text.danger,
  },
}));
