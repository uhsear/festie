import { useEffect } from 'react';
import { AccessibilityInfo, Platform, View, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Button from '../Button';
import { makeStyles, typeStyle } from '../../hooks/useTokens';

/**
 * Bottom selection bar for admin lists. Renders nothing when nothing is
 * selected. Mirrors the web SelectionBar props. It sits in the screen's column below the list, so it
 * never covers the last rows.
 */
export interface SelectionBarProps {
  count: number;
  actionLabel: string;
  onAction: () => void;
  onClear: () => void;
  busy?: boolean;
  note?: string | null;
}

export default function SelectionBar({ count, actionLabel, onAction, onClear, busy = false, note }: SelectionBarProps) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  // Android speaks the count through its live region; iOS has no live regions, so announce it.
  useEffect(() => {
    if (count > 0 && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(`${count} selected`);
  }, [count]);
  if (count === 0) return null;

  return (
    <View
      style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 12) }]}
      accessibilityRole="toolbar"
      accessibilityLabel="Selection"
    >
      <View style={styles.row}>
        <Text style={styles.count} accessibilityLiveRegion="polite">
          {count} selected
        </Text>
        <Button label="Clear" variant="ghost" size="sm" onPress={onClear} disabled={busy} style={styles.touch} />
        <Button
          label={actionLabel}
          variant="danger"
          size="sm"
          onPress={onAction}
          loading={busy}
          style={styles.touch}
        />
      </View>
      <Text style={styles.note}>Tap rows to add or remove them. {actionLabel} applies to every selected row.</Text>
      {note ? <Text style={styles.note}>{note}</Text> : null}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  bar: {
    backgroundColor: t.colors.bg.secondary,
    borderTopWidth: 1,
    borderTopColor: t.colors.border.light,
    paddingHorizontal: t.spacing[4],
    paddingVertical: t.spacing[3],
    gap: t.spacing[1],
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
  },
  count: {
    ...typeStyle('label', 600),
    color: t.colors.text.primary,
    flex: 1,
  },
  touch: {
    minHeight: 44,
  },
  note: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
  },
}));
