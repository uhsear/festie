import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFestivalReadOnly } from '@festie/shared/hooks';
import { useAuthStore, useCrewStore, useFestivalModeStore, useUIStore } from '@festie/shared/stores';
import { offlineChipState, signalStateFor } from '@festie/shared/utils';
import { useTokens, makeStyles } from '../hooks/useTokens';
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
  const { summary, isDownloading } = useOfflineDownload(festivalId);
  const now = useNow();

  // 'aging' counts as healthy: otherwise the row appears after five minutes and resizes the map mid-use.
  const signal = cachedAt == null ? null : signalStateFor(cachedAt, offlineMode, now);
  const freshness = signal !== null && (pendingSync > 0 || signal === 'offline' || signal === 'stale');
  const download = signedIn && !summary.hidden && (isDownloading || summary.overall === 'syncing' || summary.hasError);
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

/** Header button that saves the festival offline. Absent once saved; a running or failed download shows in the row. */
export function MapDownloadButton({ festivalId }: { festivalId: string }) {
  const t = useTokens();
  const styles = useStyles();
  const signedIn = useAuthStore((s) => !!s.user);
  const readOnly = useFestivalReadOnly();
  const offlineMode = useUIStore((s) => s.offlineMode);
  const { summary, download, isDownloading, hasMap } = useOfflineDownload(festivalId);

  const nothingToSave = summary.hidden || summary.overall === 'ready';
  const shownInRow = isDownloading || summary.overall === 'syncing' || summary.hasError;
  if (!signedIn || readOnly || nothingToSave || shownInRow) return null;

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
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
