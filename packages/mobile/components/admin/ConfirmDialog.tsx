import { View, Text, ScrollView } from 'react-native';
import AppPressable from '../AppPressable';
import DialogShell from '../DialogShell';
import { makeStyles } from '../../hooks/useTokens';
import DialogTitle from './DialogTitle';
import { dialogStyles } from './dialogStyles';

/**
 * Reusable destructive-confirm dialog for the admin surface.
 *
 * Built on core React Native <Modal> (NO native dep) so it stays OTA-able. Used
 * to gate EVERY admin mutation — delete, grant, reset, bulk op — before the
 * shared api.* call fires. The way out stands left, the act right. A `destructive`
 * act is filled red (coralStrong, so white text passes AA); any other is aqua.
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
  /** The way out, on the left. */
  cancelLabel?: string;
  /** An act that cannot be undone or takes something from people: filled red. */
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
  cancelLabel = 'Cancel',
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
        <DialogTitle text={title} />
        <Text style={styles.message}>{message}</Text>

        <View style={styles.actions}>
          <AppPressable
            style={[styles.button, styles.cancelButton, busy && styles.busy]}
            onPress={onCancel}
            disabled={busy}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={cancelLabel}
            accessibilityState={{ disabled: busy }}
          >
            <Text style={[styles.cancelLabel, busy && styles.busyLabel]}>{cancelLabel}</Text>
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
