import { useEffect } from 'react';
import { AccessibilityInfo, Platform, View, Text } from 'react-native';
import Animated, { SlideInDown, SlideOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { durationEffects, durationSpatial } from '@festie/shared/tokens';
import Button from '../Button';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { makeStyles, typeStyle } from '../../hooks/useTokens';
import { ClearButton } from './AdminFields';

/**
 * Bottom selection bar for admin lists. Renders nothing when nothing is
 * selected. Mirrors the web SelectionBar props. It sits in the screen's column below the list, so it
 * never covers the last rows.
 */
export interface SelectionBarProps {
  count: number;
  actionLabel: string;
  onAction: () => void;
  /** Selects every row. Without it the act stands alone. */
  onAll?: () => void;
  onClear: () => void;
  busy?: boolean;
  /** An act that takes something away is red and quiet here, because it still asks first. Any other act is the filled one. */
  tone?: 'danger' | 'plain';
  note?: string | null;
}

export default function SelectionBar({ count, actionLabel, onAction, onAll, onClear, busy = false, tone = 'danger', note }: SelectionBarProps) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReduceMotion();
  const chosen = `${count.toLocaleString('en-US')} selected`;
  // Android speaks the count through its live region; iOS has no live regions, so announce it.
  useEffect(() => {
    if (count > 0 && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(chosen);
  }, [count, chosen]);
  if (count === 0) return null;

  const act = {
    label: actionLabel,
    size: 'lg' as const,
    onPress: onAction,
    loading: busy,
    style: styles.button,
    accessibilityHint: `${actionLabel} applies to every selected row.`,
  };
  return (
    <Animated.View
      style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 12) }]}
      entering={reduceMotion ? undefined : SlideInDown.duration(durationSpatial.med)}
      exiting={reduceMotion ? undefined : SlideOutDown.duration(durationEffects.fast)}
      accessibilityRole="toolbar"
    >
      <View style={styles.countRow}>
        <Text style={styles.count} accessibilityLiveRegion="polite">
          {chosen}
        </Text>
        <ClearButton label="Clear the selection" onPress={onClear} disabled={busy} />
      </View>
      {note ? <Text style={styles.note}>{note}</Text> : null}
      <View style={styles.actions}>
        {tone === 'danger' ? <Button {...act} variant="quiet" tone="danger" /> : <Button {...act} />}
        {onAll ? <Button label="Select all" variant="quiet" size="lg" onPress={onAll} disabled={busy} style={styles.button} /> : null}
      </View>
    </Animated.View>
  );
}

const useStyles = makeStyles((t) => ({
  bar: {
    backgroundColor: t.colors.bg.card,
    borderTopWidth: 1,
    borderTopColor: t.colors.border.edge,
    paddingHorizontal: t.spacing[4],
    paddingTop: t.spacing[1],
    gap: t.spacing[1],
  },
  countRow: {
    flexDirection: 'row',
    alignItems: 'center',
    // The X stands level with the end of the buttons, not its touch target.
    marginRight: -t.spacing[3],
  },
  count: {
    ...typeStyle('label', 600),
    color: t.colors.text.primary,
    flex: 1,
  },
  note: {
    ...typeStyle('label', 400),
    color: t.colors.text.secondary,
    paddingBottom: t.spacing[1],
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: t.spacing[2],
  },
  button: {
    flexGrow: 1,
    flexBasis: 124,
  },
}));
