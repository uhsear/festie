import { View, Text, ScrollView } from 'react-native';
import AppPressable from '../AppPressable';
import DialogShell from '../DialogShell';
import { makeStyles, typeStyle } from '../../hooks/useTokens';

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
            <Text style={destructive ? styles.confirmDangerLabel : styles.confirmPrimaryLabel}>
              {busy ? 'Working…' : confirmLabel}
            </Text>
          </AppPressable>
        </View>
      </ScrollView>
    </DialogShell>
  );
}

const useStyles = makeStyles((t) => ({
  card: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: t.colors.bg.secondary,
    borderRadius: t.radii.lg,
    borderWidth: 1,
    borderColor: t.colors.border.light,
    padding: t.spacing[5],
    maxHeight: '85%',
  },
  cardContent: {
    gap: t.spacing[3],
  },
  title: {
    ...typeStyle('title'),
    color: t.colors.text.primary,
  },
  message: {
    ...typeStyle('body'),
    color: t.colors.text.secondary,
  },
  actions: {
    gap: t.spacing[3],
    marginTop: t.spacing[2],
  },
  button: {
    minHeight: 48,
    borderRadius: t.radii.default,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: t.spacing[3],
    paddingHorizontal: t.spacing[4],
  },
  cancelButton: {
    backgroundColor: t.colors.bg.primary,
    borderWidth: 1,
    borderColor: t.colors.border.light,
  },
  busy: {
    opacity: 0.6,
  },
  cancelLabel: {
    ...typeStyle('label', 600),
    color: t.colors.text.primary,
  },
  confirmPrimary: {
    backgroundColor: t.colors.accent.aqua,
  },
  confirmPrimaryLabel: {
    ...typeStyle('label', 600),
    // Dark ink on filled aqua — the AA-passing pair per the accent rule.
    color: t.colors.text.onLightAccent,
  },
  confirmDanger: {
    // Deepened coral fill — ~6.04:1 against white, passes AA for the label.
    backgroundColor: t.colors.accent.coralStrong,
  },
  confirmDangerLabel: {
    ...typeStyle('label', 600),
    color: t.colors.text.onAccent,
  },
}));
