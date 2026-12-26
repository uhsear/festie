import { useEffect } from 'react';
import { View, Text, AccessibilityInfo, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSaveStatus } from '@festie/shared/hooks';
import type { SaveStatusKind } from '@festie/shared/utils';
import { useTokens, makeStyles, typeStyle, MAX_FONT_SCALE } from '../hooks/useTokens';

const ICONS: Record<SaveStatusKind, keyof typeof Ionicons.glyphMap> = {
  saved: 'checkmark',
  saving: 'sync',
  syncing: 'sync',
  offline: 'cloud-offline-outline',
  failed: 'alert-circle',
};

/** Lineup header save state: Saving, Saved, Syncing, Offline or Not saved. Renders nothing when idle. */
export default function SaveStatusChip() {
  const status = useSaveStatus();
  const t = useTokens();
  const styles = useStyles();
  const label = status?.label;
  // accessibilityLiveRegion is Android-only; tell VoiceOver when the state changes (e.g. "Not saved").
  useEffect(() => {
    if (label && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(label);
  }, [label]);
  if (!status) return null;

  // Only offline gets the wash: it is amber and must not sit behind the red failed text.
  const offline = status.kind === 'offline';
  const color =
    status.kind === 'failed' ? t.colors.text.danger : offline ? t.colors.accent.amber : t.colors.text.muted;

  return (
    <View
      style={[styles.chip, offline && styles.chipWarn]}
      accessible
      accessibilityRole="text"
      accessibilityLabel={status.label}
      accessibilityLiveRegion="polite"
    >
      <Ionicons name={ICONS[status.kind]} size={t.iconSize.sm} color={color} />
      <Text style={[styles.text, status.kind === 'failed' && { color }]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {status.label}
      </Text>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[1],
    paddingVertical: t.spacing[1],
  },
  chipWarn: {
    paddingHorizontal: t.spacing[2],
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.amberAlpha[12],
  },
  text: {
    ...typeStyle('label', 400),
    color: t.colors.text.secondary,
  },
}));
