import type { ReactNode } from 'react';
import { View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import AppSwitch from './AppSwitch';
import AppPressable from './AppPressable';
import { stackedRowStyles } from './account/styles';
import { makeStyles, useLargeText } from '../hooks/useTokens';

/**
 * A settings row whose whole surface toggles its switch, and whose hint is read with the switch.
 * `children` is the icon and text block; the switch sits at the end, or under them at large text.
 */
export default function ToggleRow({
  label,
  hint,
  value,
  disabled,
  onValueChange,
  style,
  children,
}: {
  label: string;
  hint?: string;
  value: boolean;
  disabled?: boolean;
  onValueChange: (v: boolean) => void;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const styles = useStyles();
  const large = useLargeText();
  return (
    <AppPressable
      style={[styles.row, style, large && styles.rowStacked]}
      disabled={disabled}
      onPress={() => onValueChange(!value)}
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ checked: value, disabled: !!disabled }}
    >
      {large ? <View style={styles.stackedBody}>{children}</View> : children}
      <AppSwitch
        style={large && styles.switchStacked}
        value={value}
        disabled={disabled}
        onValueChange={onValueChange}
        accessibilityLabel={label}
        accessibilityHint={hint}
        accessibilityState={{ checked: value, disabled: !!disabled }}
      />
    </AppPressable>
  );
}

const useStyles = makeStyles((t) => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[3],
    paddingHorizontal: t.spacing[4],
    // The measures of a Row.
    paddingVertical: t.spacing[2],
    minHeight: 56,
  },
  rowStacked: {
    flexDirection: 'column',
    alignItems: 'flex-end',
  },
  switchStacked: stackedRowStyles.switchStacked,
  // Keeps the text block in a row: its flex:1 would collapse it in the stacked column.
  stackedBody: {
    alignSelf: 'stretch',
    flexDirection: 'row',
  },
}));
