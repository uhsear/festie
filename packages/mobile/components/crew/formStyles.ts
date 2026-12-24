import type { TextStyle, ViewStyle } from 'react-native';
import { typeStyle, type Tokens } from '../../hooks/useTokens';

/** The inline create/edit form and icon button of the crew tool cards. Spread first, override after. */
export const crewFormStyles = (t: Tokens) =>
  ({
    container: {
      gap: t.spacing[3],
    },
    formBox: {
      gap: t.spacing[2],
      padding: t.spacing[3],
      borderRadius: t.radii.default,
      borderWidth: 1,
      borderColor: t.colors.border.default,
      backgroundColor: t.colors.bg.secondary,
    },
    formHeader: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    formTitle: {
      ...typeStyle('label'),
      color: t.colors.text.primary,
      flex: 1,
    },
    fieldFlush: { marginBottom: 0 },
    fieldLabel: {
      ...typeStyle('caption'),
      color: t.colors.text.secondary,
    },
    iconButton: {
      padding: t.spacing[1],
      // WCAG 2.5.5 / Apple HIG >=44pt touch target for these small (14-18px)
      // icon-only controls — padding alone can't reach it.
      minWidth: 44,
      minHeight: 44,
      alignItems: 'center',
      justifyContent: 'center',
    },
  }) satisfies Record<string, ViewStyle | TextStyle>;
