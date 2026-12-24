import type { TextStyle, ViewStyle } from 'react-native';
import { typeStyle, type Tokens } from '../../hooks/useTokens';

/** The card, settings row, inline form and "Saved" line of the account sections. Spread first, override after. */
export const accountSectionStyles = (t: Tokens) =>
  ({
    card: {
      backgroundColor: t.colors.bg.card,
      borderRadius: t.radii.default,
      borderWidth: 1,
      borderColor: t.colors.border.default,
      overflow: 'hidden',
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.spacing[3],
      paddingHorizontal: t.spacing[4],
      paddingVertical: t.spacing[3],
      minHeight: 56,
    },
    rowIcon: {
      width: 24,
      alignItems: 'center',
    },
    rowBody: {
      flex: 1,
      gap: t.spacing[1],
    },
    rowTitle: {
      ...typeStyle('body'),
      color: t.colors.text.primary,
    },
    rowHint: {
      ...typeStyle('caption'),
      color: t.colors.text.secondary,
    },
    form: {
      paddingHorizontal: t.spacing[4],
      paddingBottom: t.spacing[4],
      gap: t.spacing[3],
      borderTopWidth: 1,
      borderTopColor: t.colors.border.default,
      paddingTop: t.spacing[3],
    },
    savedRow: {
      flexDirection: 'row',
      alignItems: 'center',
      marginTop: -t.spacing[1],
    },
    savedIcon: {
      marginRight: 4,
    },
    savedText: {
      ...typeStyle('caption'),
      color: t.colors.status.verified,
    },
  }) satisfies Record<string, ViewStyle | TextStyle>;
