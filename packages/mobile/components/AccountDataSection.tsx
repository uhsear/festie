import { useState } from 'react';
import { View, Text, ActivityIndicator, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ACCOUNT_COPY, DATA_COPY } from '@festie/shared/constants';
import { exportErrorMessage } from '@festie/shared/services';
import { useFestivalDataStore, useUIStore } from '@festie/shared/stores';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import { useHaptics } from '../hooks/useHaptics';
import AppPressable from './AppPressable';
import { shareAccountExport } from '../lib/exportData';
import { useOfflineDownload } from '../hooks/useOfflineDownload';

/**
 * Data download for the Account screen — the mobile analog of the web "Download my data"
 * card. shareAccountExport() fetches GET /account/export, writes a JSON file to the cache
 * directory and opens the OS share sheet. The server allows one export a day;
 * exportErrorMessage turns the 429 into plain words with a local time.
 * The same card holds the delete row for the current festival's saved map.
 */
export default function AccountDataSection() {
  const t = useTokens();
  const styles = useStyles();
  const haptics = useHaptics();
  const offlineMode = useUIStore((s) => s.offlineMode);
  const festival = useFestivalDataStore((s) => s.currentFestival);
  const [busy, setBusy] = useState(false);

  const handleExport = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await shareAccountExport();
      haptics.success();
    } catch (err) {
      haptics.warning();
      useUIStore.getState().showToast(exportErrorMessage(err), { kind: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const disabled = busy || offlineMode;

  return (
    <View style={styles.card}>
      <AppPressable
        style={styles.row}
        onPress={() => void handleExport()}
        disabled={disabled}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityHint={offlineMode ? ACCOUNT_COPY.offlineHint : undefined}
        accessibilityState={{ disabled, busy }}
      >
        <View style={styles.rowIcon}>
          <Ionicons
            name="download-outline"
            size={t.iconSize.md}
            color={t.colors.text.secondary}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          />
        </View>
        <View style={styles.rowBody}>
          <Text style={styles.rowTitle}>{DATA_COPY.title}</Text>
          <Text style={styles.rowHint}>{busy ? DATA_COPY.busy : DATA_COPY.hint}</Text>
        </View>
        {busy ? (
          <ActivityIndicator size="small" color={t.colors.accent.aqua} />
        ) : (
          <Ionicons
            name="share-outline"
            size={t.iconSize.action}
            color={t.colors.text.placeholder}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          />
        )}
      </AppPressable>
      {festival ? <DeleteMapRow festivalId={festival.id} festivalName={festival.name} /> : null}
    </View>
  );
}

function DeleteMapRow({ festivalId, festivalName }: { festivalId: string; festivalName: string }) {
  const t = useTokens();
  const styles = useStyles();
  const { hasMap, mapReady, removeMap } = useOfflineDownload(festivalId);
  if (!hasMap || !mapReady) return null;
  // At a venue with no signal the map cannot be downloaded again, so one stray tap must not delete it.
  const confirmDelete = () =>
    Alert.alert('Delete downloaded map?', 'The map will not work offline until you download it again.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: removeMap },
    ], { cancelable: true });
  return (
    <AppPressable style={[styles.row, styles.rowDivider]} onPress={confirmDelete} activeOpacity={0.7} accessibilityRole="button">
      <View style={styles.rowIcon}>
        <Ionicons
          name="trash-outline"
          size={t.iconSize.md}
          color={t.colors.text.secondary}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        />
      </View>
      <View style={styles.rowBody}>
        <Text style={styles.rowTitle}>Delete downloaded map</Text>
        <Text style={styles.rowHint}>{festivalName}</Text>
      </View>
    </AppPressable>
  );
}

const useStyles = makeStyles((t) => ({
  card: {
    backgroundColor: t.colors.bg.secondary,
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[3],
    minHeight: 56,
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: t.colors.border.default,
  },
  rowIcon: {
    width: 24,
    alignItems: 'center',
  },
  rowBody: {
    flex: 1,
    gap: t.spacing[1],
  },
  rowTitle: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
  },
  rowHint: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
}));
