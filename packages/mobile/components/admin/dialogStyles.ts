import type { TextStyle, ViewStyle } from 'react-native';
import { typeStyle, type Tokens } from '../../hooks/useTokens';

/** Style entries the admin dialogs share. Each dialog adds its own maxHeight and dimmed state. */
export const dialogStyles = (t: Tokens) =>
  ({
    card: {
      width: '100%',
      maxWidth: 400,
      backgroundColor: t.colors.bg.secondary,
      borderRadius: t.radii.lg,
      borderWidth: 1,
      borderColor: t.colors.border.light,
      padding: t.spacing[5],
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
    cancelButton: { backgroundColor: t.colors.bg.primary, borderWidth: 1, borderColor: t.colors.border.light },
    cancelLabel: { ...typeStyle('label', 600), color: t.colors.text.primary },
    confirmPrimary: { backgroundColor: t.colors.accent.aqua },
    // Dark ink on filled aqua: the AA-passing pair per the accent rule.
    confirmPrimaryLabel: { ...typeStyle('label', 600), color: t.colors.text.onLightAccent },
    // Deepened coral fill, about 6.04:1 against white, passes AA for the label.
    confirmDanger: { backgroundColor: t.colors.accent.coralStrong },
    confirmDangerLabel: { ...typeStyle('label', 600), color: t.colors.text.onAccent },
  }) satisfies Record<string, ViewStyle | TextStyle>;
