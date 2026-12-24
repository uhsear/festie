import { Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFestivalReadOnly } from '@festie/shared/hooks';
import { useAuthStore, useCrewStore, useFestivalModeStore, useUIStore } from '@festie/shared/stores';
import { offlineChipState, signalStateFor } from '@festie/shared/utils';
import { useTokens, useLargeText, makeStyles, typeStyle, MAX_FONT_SCALE } from '../hooks/useTokens';
import { useNow } from '../hooks/useNow';
import { useOfflineDownload } from '../hooks/useOfflineDownload';
import AppPressable from './AppPressable';
import FreshnessChip from './FreshnessChip';
import OfflineStatusChip from './OfflineStatusChip';
import { LowPowerIndicator } from './LowPowerControls';

/** The row under the Map header. Absent while all is well, so the map gets the height. */
export function MapStatusRow({ festivalId }: { festivalId: string }) {
  const styles = useStyles();
  const signedIn = useAuthStore((s) => !!s.user);
  const offlineMode = useUIStore((s) => s.offlineMode);
  const pendingSync = useUIStore((s) => s.pendingSync);
  const cachedAt = useCrewStore((s) => s._cachedAt);
  const lowPowerMode = useFestivalModeStore((s) => s.lowPowerMode);
  const { summary, isDownloading, hasMap } = useOfflineDownload(festivalId);
  const now = useNow();

  // 'aging' counts as healthy: otherwise the row appears after five minutes and resizes the map mid-use.
  const signal = cachedAt == null ? null : signalStateFor(cachedAt, offlineMode, now);
  const freshness = signal !== null && (pendingSync > 0 || signal === 'offline' || signal === 'stale');
  const download =
    signedIn && hasMap && !summary.hidden && (isDownloading || summary.overall === 'syncing' || summary.hasError);
  if (!freshness && !download && !lowPowerMode) return null;

  return (
    <View style={styles.row}>
      {freshness ? <FreshnessChip surface="crew" /> : null}
      {download ? <OfflineStatusChip /> : null}
      {/* Says why the GPS dot is slow to move in low power (see OfflineMap's watchPositionAsync). */}
      <LowPowerIndicator />
    </View>
  );
}

/**
 * Header button that saves the festival offline. Absent once saved; a running or failed download shows in the row.
 * With no offline map it is absent too: here it would read as a map download. Lineup and Picks save the schedule.
 */
export function MapDownloadButton({ festivalId }: { festivalId: string }) {
  const t = useTokens();
  const styles = useStyles();
  const signedIn = useAuthStore((s) => !!s.user);
  const readOnly = useFestivalReadOnly();
  const offlineMode = useUIStore((s) => s.offlineMode);
  const { summary, download, isDownloading, hasMap } = useOfflineDownload(festivalId);
  // The title, the compass and the bell share this row.
  const largeText = useLargeText();
  const iconOnly = useWindowDimensions().width < 375 || largeText;

  const nothingToSave = summary.hidden || summary.overall === 'ready';
  const shownInRow = isDownloading || summary.overall === 'syncing' || summary.hasError;
  if (!signedIn || readOnly || nothingToSave || shownInRow || !hasMap) return null;

  const { label, blocked } = offlineChipState(summary, { offline: offlineMode, isDownloading, hasMap });
  return (
    <AppPressable
      borderless
      testID="map-download"
      style={styles.button}
      onPress={download}
      disabled={blocked}
      accessibilityRole="button"
      accessibilityLabel={blocked ? label : `${label}. Not saved yet: ${summary.pending.join(', ')}`}
      accessibilityState={{ disabled: blocked }}
    >
      <Ionicons
        name="download-outline"
        size={t.iconSize.md}
        color={blocked ? t.colors.text.muted : t.colors.text.secondary}
      />
      {iconOnly ? null : (
        <Text style={[styles.buttonText, blocked && styles.buttonTextBlocked]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {/* A word of the spoken label, so voice control finds the button by what it shows. */}
          {'Download\u00A0'}
        </Text>
      )}
    </AppPressable>
  );
}

const useStyles = makeStyles((t) => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: t.spacing[2],
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[2],
  },
  button: {
    minWidth: 44,
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: t.spacing[1],
  },
  buttonText: {
    ...typeStyle('caption', 600),
    color: t.colors.text.secondary,
  },
  buttonTextBlocked: {
    color: t.colors.text.muted,
  },
}));
