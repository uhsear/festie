import { View, Text, ScrollView } from 'react-native';
import AppPressable from '../AppPressable';
import DialogShell from '../DialogShell';
import { makeStyles } from '../../hooks/useTokens';
import { dialogStyles } from './dialogStyles';

/**
 * Reusable destructive-confirm dialog for the admin surface.
 *
 * Built on core React Native <Modal> (NO native dep) so it stays OTA-able. Used
 * to gate EVERY admin mutation — delete, grant, reset, bulk op — before the
 * shared api.* call fires. When `destructive`, the confirm button uses the
 * coral danger token (filled coralStrong for AA-passing white label text per
 * the accent rule in shared/tokens/colors.ts); otherwise it uses the aqua
 * primary accent with dark ink.
 *
 * Pattern: the parent owns the visible/onConfirm/onCancel state, mirroring the
 * inline-edit sections (AccountDisplayNameSection et al.) — this component is
 * purely presentational.
 */
export interface ConfirmDialogProps {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  /** When true, the confirm button is styled as a danger action (coral). */
  destructive?: boolean;
  /** While the action runs: both buttons disable, the confirm label reads "Working…" and a backdrop tap does nothing. */
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

const noop = () => {};

export default function ConfirmDialog({
  visible,
  title,
  message,
  confirmLabel,
  destructive = false,
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const styles = useStyles();

  return (
    <DialogShell visible={visible} onClose={busy ? noop : onCancel} cardStyle={styles.card}>
      <ScrollView
        contentContainerStyle={styles.cardContent}
        showsVerticalScrollIndicator={false}
        bounces={false}
      >
        <Text style={styles.title} accessibilityRole="header">
          {title}
        </Text>
        <Text style={styles.message}>{message}</Text>

        <View style={styles.actions}>
          <AppPressable
            style={[styles.button, styles.cancelButton]}
            onPress={onCancel}
            disabled={busy}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Cancel"
            accessibilityState={{ disabled: busy }}
          >
            <Text style={styles.cancelLabel}>Cancel</Text>
          </AppPressable>

          <AppPressable
            style={[styles.button, destructive ? styles.confirmDanger : styles.confirmPrimary, busy && styles.busy]}
            onPress={onConfirm}
            disabled={busy}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={busy ? 'Working' : confirmLabel}
            accessibilityState={{ disabled: busy, busy }}
          >
            <Text style={[destructive ? styles.confirmDangerLabel : styles.confirmPrimaryLabel, busy && styles.busyLabel]}>
              {busy ? 'Working…' : confirmLabel}
            </Text>
          </AppPressable>
        </View>
      </ScrollView>
    </DialogShell>
  );
}

const useStyles = makeStyles((t) => {
  const base = dialogStyles(t);
  return {
    ...base,
    card: { ...base.card, maxHeight: '85%' },
    busy: { backgroundColor: t.colors.bg.disabled },
    busyLabel: { color: t.colors.text.disabled },
  };
});
