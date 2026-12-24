import type { TextStyle, ViewStyle } from 'react-native';
import { typeStyle, type Tokens } from '../../hooks/useTokens';

/** A switch row at large text: the words take the full width and the switch goes under them. */
export const stackedRowStyles = {
  rowStacked: { flexDirection: 'column', alignItems: 'flex-end' },
  // flex 0, because flex 1 collapses the words in a column.
  rowBodyStacked: { flex: 0, alignSelf: 'stretch' },
  // React Native's iOS Switch sets alignSelf 'flex-start' itself, so the row's alignItems does not reach it.
  switchStacked: { alignSelf: 'flex-end' },
} satisfies Record<string, ViewStyle>;

/** The card, settings row, inline form and "Saved" line of the account sections. Spread first, override after. */
export const accountSectionStyles = (t: Tokens) =>
  ({
    ...stackedRowStyles,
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
