import { useEffect, useState } from 'react';
import { View, Text } from 'react-native';
import { useCrewStore, useFestivalDataStore, useUIStore } from '@festie/shared/stores';
import { useFestivalReadOnly } from '@festie/shared/hooks';
import { formatFreshnessLabel, signalGlows, signalIsNotable, signalStateFor } from '@festie/shared/utils';
import { useTokens, makeStyles, typeStyle, MAX_FONT_SCALE } from '../hooks/useTokens';

type Surface = 'crew' | 'schedule';

interface FreshnessChipProps {
  /**
   * Which cache timestamp drives the freshness label:
   *  - `crew`     → crewStore._cachedAt (crew surfaces)
   *  - `schedule` → festivalDataStore._festivalCachedAt (schedule surfaces)
   */
  surface: Surface;
  /** Render nothing unless the data is stale, the phone is offline or a change is queued. */
  onlyWhenNotable?: boolean;
  /** With `onlyWhenNotable`: the festival is archived, so old data is not worth a chip. */
  frozen?: boolean;
}

/**
 * Offline-honest freshness chip. Renders "Updated N ago" when online or
 * "Showing offline data, updated N ago" when `uiStore.offlineMode` is set,
 * with a small "N queued" badge driven by `uiStore.pendingSync`.
 *
 * The relative-time label comes from the SHARED `formatFreshnessLabel` util (single source
 * of truth across web + mobile). The "N ago" value advances from the device
 * clock — even on a cold offline launch — via a 30s tick.
 *
 * Renders nothing until the surface has been cached at least once. The schedule surface shows the
 * age only when `signalIsNotable` says so (a read-only festival's lineup cannot go out of date), and
 * the badge alone when a queued change is the only news.
 */
export default function FreshnessChip({ surface, onlyWhenNotable = false, frozen = false }: FreshnessChipProps) {
  const t = useTokens();
  const styles = useStyles();

  const offlineMode = useUIStore((s) => s.offlineMode);
  const pendingSync = useUIStore((s) => s.pendingSync);
  const crewCachedAt = useCrewStore((s) => s._cachedAt);
  const festivalCachedAt = useFestivalDataStore((s) => s._festivalCachedAt);
  const cachedAt = surface === 'crew' ? crewCachedAt : festivalCachedAt;
  const readOnly = useFestivalReadOnly();

  // Re-render on a 30s tick so "updated N ago" keeps advancing from the device
  // clock without any network.
  const [, setTick] = useState(0);
  useEffect(() => {
    if (cachedAt == null) return;
    const id = setInterval(() => setTick((n) => n + 1), 30_000);
    return () => clearInterval(id);
  }, [cachedAt]);

  const label = formatFreshnessLabel(cachedAt, offlineMode);
  if (!label || cachedAt == null) return null;

  // Colour is never alone (tokens/colors.ts): the age numeral is in the label, and the dot is a
  // shape: filled with a glow (live), hollow ring (aging), dashed ring (stale), dotted ring
  // (offline). Stale and offline lose the glow.
  const signal = signalStateFor(cachedAt, offlineMode);
  if (onlyWhenNotable && !signalIsNotable(signal, pendingSync, frozen)) return null;
  // The age of a crew location always matters; the age of a lineup only once it is worth a chip.
  const showAge = surface === 'crew' || signalIsNotable(signal, 0, readOnly);
  if (!showAge && pendingSync === 0) return null;
  // Aging is not a warning, so it never takes the amber of `confidence.aging`: amber means pending or offline.
  const confidenceColor = signal === 'aging' ? t.colors.text.muted : t.colors.confidence[signal === 'offline' ? 'stale' : signal];
  const dotShape = signalGlows(signal)
    ? { backgroundColor: confidenceColor }
    : {
        borderWidth: 1.5,
        borderColor: confidenceColor,
        borderStyle: signal === 'offline' ? ('dotted' as const) : signal === 'stale' ? ('dashed' as const) : ('solid' as const),
      };

  const a11yAge = signal === 'stale' ? `${label}, may be out of date` : label;
  const a11yQueued = `${pendingSync} change${pendingSync === 1 ? '' : 's'} queued`;
  const a11yLabel = [showAge && a11yAge, pendingSync > 0 && a11yQueued].filter(Boolean).join(', ');

  return (
    <View style={styles.row} accessible accessibilityRole="text" accessibilityLabel={a11yLabel}>
      {showAge ? (
        <View style={styles.chip}>
          <View style={styles.dotSlot} accessible={false}>
            {/* The glow: a soft halo behind the dot, live only. A shadow would need elevation on Android. */}
            {signalGlows(signal) ? <View style={[styles.halo, { backgroundColor: confidenceColor }]} /> : null}
            <View style={[styles.dot, dotShape]} />
          </View>
          <Text style={styles.chipText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {/* Trailing NBSP absorbs Fabric's single-line self-under-measure, so "…just now"
                doesn't drop its last glyph. */}
            {label + '\u00A0'}
          </Text>
        </View>
      ) : null}

      {pendingSync > 0 ? (
        <View style={styles.chip} accessible={false}>
          <View style={[styles.dot, styles.queuedDot]} />
          <Text style={styles.chipText} maxFontSizeMultiplier={MAX_FONT_SCALE}>{pendingSync} queued</Text>
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    flexWrap: 'wrap',
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    maxWidth: '100%',
    paddingVertical: t.spacing[1],
  },
  dotSlot: {
    width: 14,
    height: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  halo: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: 7,
    opacity: 0.3,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  chipText: {
    ...typeStyle('label', 400, { tabular: true }),
    color: t.colors.text.secondary,
    flexShrink: 1,
  },
  // Hollow: the changes wait.
  queuedDot: {
    borderWidth: 2,
    borderColor: t.colors.text.secondary,
  },
}));
