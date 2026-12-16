import { View, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuthStore, useFestivalDataStore, useUIStore } from '@festie/shared/stores';
import { offlineActionLabel, offlineStatusLabel } from '@festie/shared/utils';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';
import { useTokens, makeStyles, typeStyle, MAX_FONT_SCALE } from '../hooks/useTokens';
import { useOfflineDownload } from '../hooks/useOfflineDownload';
import { useOfflinePackReminder } from '../hooks/useOfflinePackReminder';
import AppPressable from './AppPressable';

/**
 * One-line offline status for a festival surface. "Available offline · synced
 * 5m ago" when saved, otherwise a button that starts the same download as the
 * My Picks card. Renders nothing for a guest, with no festival, or when the
 * festival is over and nothing was saved. With `remind`, it also schedules the
 * day-before offline reminder; pass it on one surface only.
 */
export default function OfflineStatusChip({ remind = false }: { remind?: boolean }) {
  const user = useAuthStore((s) => s.user);
  const festivalId = useFestivalDataStore((s) => s.currentFestival?.id ?? null);
  if (!user || !festivalId) return null;
  return <Chip festivalId={festivalId} remind={remind} />;
}

const CHIP_HIT_SLOP = { top: 6, bottom: 6, left: 6, right: 6 };

function Chip({ festivalId, remind }: { festivalId: string; remind: boolean }) {
  const t = useTokens();
  const styles = useStyles();
  const { summary, download, isDownloading, hasMap } = useOfflineDownload(festivalId);
  const offlineMode = useUIStore((s) => s.offlineMode);
  // Only one surface (the festival home) owns the day-before reminder.
  useOfflinePackReminder(festivalId, summary.overall === 'ready', remind, hasMap);

  if (summary.hidden) return null;

  const { overall } = summary;
  // Coral and "incomplete" only when a step failed; unsaved steps are neutral.
  const failed = overall === 'partial' && summary.hasError;
  // Downloading needs signal: offline, say so and disable instead of failing every step (web does the same).
  const offlineBlocked = offlineMode && !isDownloading;
  const label = offlineBlocked
    ? offlineActionLabel(summary, true)
    : failed
      ? `Offline download incomplete · ${RETRY_LABEL}`
      : offlineStatusLabel(summary, undefined, hasMap);
  const a11yLabel =
    overall === 'partial' && summary.pending.length && !offlineBlocked ? `${label}. Not saved yet: ${summary.pending.join(', ')}` : label;
  const icon = overall === 'ready' ? 'checkmark-circle' : failed ? 'alert-circle' : 'download-outline';
  const iconColor = overall === 'ready' ? t.colors.accent.aqua : failed ? t.colors.accent.coral : t.colors.text.muted;

  const content = (
    <>
      <View style={styles.chipBg} pointerEvents="none" />
      <Ionicons name={icon} size={t.iconSize.compact} color={iconColor} />
      {/* Trailing NBSP absorbs Fabric's single-line under-measure (see FreshnessChip). */}
      <Text style={styles.chipText} maxFontSizeMultiplier={MAX_FONT_SCALE} textBreakStrategy="simple">
        {label + '\u00A0'}
      </Text>
    </>
  );

  if (overall === 'ready') {
    return (
      <View style={styles.row}>
        <View style={styles.chip} accessible accessibilityRole="text" accessibilityLabel={label}>
          {content}
        </View>
      </View>
    );
  }

  return (
    <View style={styles.row}>
      <AppPressable
        style={[styles.chip, styles.chipButton]}
        onPress={download}
        disabled={isDownloading || offlineBlocked}
        hitSlop={CHIP_HIT_SLOP}
        accessibilityRole="button"
        accessibilityLabel={a11yLabel}
        accessibilityState={{ busy: isDownloading, disabled: isDownloading || offlineBlocked }}
      >
        {content}
      </AppPressable>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[1],
  },
  // 32 pt like the phase chips beside it on the Lineup; hitSlop restores the 44 pt target.
  chipButton: {
    minHeight: 32,
  },
  // Bg lives on an absolutely-positioned sibling so the Text is never clipped
  // to the rounded bounds on Android (same pattern as FreshnessChip).
  chipBg: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.bg.secondary,
  },
  chipText: {
    ...typeStyle('caption'),
    color: t.colors.text.primary,
    flexShrink: 1,
  },
}));
