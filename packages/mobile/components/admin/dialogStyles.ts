import type { TextStyle, ViewStyle } from 'react-native';
import { typeStyle, type Tokens } from '../../hooks/useTokens';

/** Style entries the admin dialogs share. Each dialog adds its own maxHeight and disabled pair. */
export const dialogStyles = (t: Tokens) =>
  ({
    card: {
      width: '100%',
      maxWidth: 420,
      backgroundColor: t.colors.bg.card,
      borderRadius: t.radii.lg,
      borderWidth: 1,
      borderColor: t.colors.border.edge,
      padding: t.spacing[5],
    },
    cardContent: { gap: t.spacing[3] },
    title: { ...typeStyle('display-sm'), color: t.colors.text.primary },
    message: { ...typeStyle('body'), color: t.colors.text.secondary },
    // Equal halves, Cancel left. When a half gets under 124 px the row wraps upwards, so the act stands first.
    actions: { flexDirection: 'row', flexWrap: 'wrap-reverse', gap: t.spacing[2], marginTop: t.spacing[2] },
    button: {
      flexGrow: 1,
      flexBasis: 124,
      minHeight: 52,
      borderRadius: t.radii.pill,
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: t.spacing[2],
      paddingHorizontal: t.spacing[4],
    },
    cancelButton: { backgroundColor: t.colors.overlay[5] },
    cancelLabel: { ...typeStyle('body', 600), color: t.colors.text.primary, textAlign: 'center' },
    confirmPrimary: { backgroundColor: t.colors.accent.aqua },
    // Dark ink on filled aqua: the AA-passing pair per the accent rule.
    confirmPrimaryLabel: { ...typeStyle('body', 700), color: t.colors.text.onLightAccent, textAlign: 'center' },
    // Deepened coral fill, about 5.8:1 against white, passes AA for the label.
    confirmDanger: { backgroundColor: t.colors.accent.coralStrong },
    confirmDangerLabel: { ...typeStyle('body', 700), color: t.colors.text.onAccent, textAlign: 'center' },
  }) satisfies Record<string, ViewStyle | TextStyle>;
