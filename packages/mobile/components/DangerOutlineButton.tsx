import { ActivityIndicator, Text, type StyleProp, type ViewStyle } from 'react-native';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import AppPressable, { type AppPressableProps } from './AppPressable';

/**
 * Outlined button with danger-coloured text, for an action that only opens a confirm
 * dialog ("Stop all sharing", "Reset my share links"). DESIGN.md keeps the filled
 * coral button for SOS and for the confirm inside the dialog.
 */
interface DangerOutlineButtonProps extends Omit<AppPressableProps, 'style' | 'children'> {
  label: string;
  loading?: boolean;
  /** Spoken name and visible copy while `loading`. Defaults to `label`. */
  loadingLabel?: string;
  style?: StyleProp<ViewStyle>;
}

export default function DangerOutlineButton({
  label,
  loading = false,
  loadingLabel,
  disabled = false,
  style,
  accessibilityLabel,
  ...rest
}: DangerOutlineButtonProps) {
  const t = useTokens();
  const styles = useStyles();
  const off = disabled || loading;
  return (
    <AppPressable
      {...rest}
      style={[styles.base, off && styles.off, style]}
      disabled={off}
      accessibilityRole="button"
      accessibilityLabel={loading ? (loadingLabel ?? label) : (accessibilityLabel ?? label)}
      accessibilityState={{ ...rest.accessibilityState, disabled: off, busy: loading }}
    >
      {loading ? <ActivityIndicator size="small" color={t.colors.text.danger} /> : null}
      <Text style={[styles.label, loading && styles.labelLoading, off && styles.labelOff]}>{loading ? (loadingLabel ?? label) : label}</Text>
    </AppPressable>
  );
}

const useStyles = makeStyles((t) => ({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: t.spacing[4],
    borderRadius: t.radii.pill,
    borderWidth: 1,
    borderColor: t.colors.ring.coral,
  },
  off: { borderColor: t.colors.border.default },
  label: { ...typeStyle('label'), color: t.colors.text.danger },
  labelLoading: { marginLeft: t.spacing[2] },
  labelOff: { color: t.colors.text.disabled },
}));
