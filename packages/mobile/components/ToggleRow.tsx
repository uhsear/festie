import type { ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import AppSwitch from './AppSwitch';
import AppPressable from './AppPressable';
import { makeStyles } from '../hooks/useTokens';

/**
 * A settings row whose whole surface toggles its switch, and whose hint is read with the switch.
 * `children` is the icon and text block; the switch sits at the end.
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
  return (
    <AppPressable
      style={[styles.row, style]}
      disabled={disabled}
      onPress={() => onValueChange(!value)}
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ checked: value, disabled: !!disabled }}
    >
      {children}
      <AppSwitch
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
    paddingVertical: t.spacing[3],
    minHeight: 52,
  },
}));
