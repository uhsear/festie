import { useEffect, useState } from 'react';
import { View, Text, ScrollView } from 'react-native';
import AppPressable from '../AppPressable';
import DialogShell from '../DialogShell';
import { LabeledTextInput } from './AdminFields';
import { makeStyles, typeStyle } from '../../hooks/useTokens';

export interface PromptDialogProps {
  visible: boolean;
  title: string;
  message?: string;
  label: string;
  placeholder?: string;
  confirmLabel: string;
  /** When true, the confirm button stays off until the field has text. */
  required?: boolean;
  destructive?: boolean;
  maxLength?: number;
  /** Shown under the field. The typed value stays: it resets only when `visible` flips on. */
  error?: string | null;
  onConfirm: (value: string) => void;
  onCancel: () => void;
}

/**
 * Admin text prompt: the mobile twin of the web PromptDialog. The text field opens only when the
 * admin starts the action, so a list card does not carry a note box it rarely needs.
 */
export default function PromptDialog({
  visible,
  title,
  message,
  label,
  placeholder,
  confirmLabel,
  required = false,
  destructive = false,
  maxLength = 500,
  error,
  onConfirm,
  onCancel,
}: PromptDialogProps) {
  const styles = useStyles();
  const [value, setValue] = useState('');
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- each opening starts with an empty field.
    if (visible) setValue('');
  }, [visible]);
  const blocked = required && value.trim() === '';

  return (
    <DialogShell visible={visible} onClose={onCancel} cardStyle={styles.card}>
      <ScrollView contentContainerStyle={styles.cardContent} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} bounces={false}>
        <Text style={styles.title} accessibilityRole="header">
          {title}
        </Text>
        {message ? <Text style={styles.message}>{message}</Text> : null}
        <LabeledTextInput label={label} value={value} onChangeText={setValue} placeholder={placeholder} maxLength={maxLength} error={error} multiline />
        <View style={styles.actions}>
          <AppPressable style={[styles.button, styles.cancelButton]} onPress={onCancel} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel="Cancel">
            <Text style={styles.cancelLabel}>Cancel</Text>
          </AppPressable>
          <AppPressable
            style={[styles.button, destructive ? styles.confirmDanger : styles.confirmPrimary, blocked ? styles.disabled : null]}
            onPress={() => onConfirm(value.trim())}
            disabled={blocked}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={confirmLabel}
            accessibilityState={{ disabled: blocked }}
          >
            <Text style={destructive ? styles.confirmDangerLabel : styles.confirmPrimaryLabel}>{confirmLabel}</Text>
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
  cardContent: { gap: t.spacing[3] },
  title: { ...typeStyle('title'), color: t.colors.text.primary },
  message: { ...typeStyle('body'), color: t.colors.text.secondary },
  actions: { gap: t.spacing[3], marginTop: t.spacing[2] },
  button: {
    minHeight: 48,
    borderRadius: t.radii.default,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: t.spacing[3],
    paddingHorizontal: t.spacing[4],
  },
  disabled: { opacity: 0.5 },
  cancelButton: { backgroundColor: t.colors.bg.primary, borderWidth: 1, borderColor: t.colors.border.light },
  cancelLabel: { ...typeStyle('label', 600), color: t.colors.text.primary },
  confirmPrimary: { backgroundColor: t.colors.accent.aqua },
  confirmPrimaryLabel: { ...typeStyle('label', 600), color: t.colors.text.onLightAccent },
  confirmDanger: { backgroundColor: t.colors.accent.coralStrong },
  confirmDangerLabel: { ...typeStyle('label', 600), color: t.colors.text.onAccent },
}));
