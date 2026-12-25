import { Ionicons } from '@expo/vector-icons';
import Row from '../Row';
import { useTokens } from '../../hooks/useTokens';

/** A single navigational Row inside a settings card: icon, title, optional hint and a trailing mark. */
export default function LinkRow({
  icon,
  title,
  hint,
  external,
  divider,
  onPress,
  testID,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  hint?: string;
  /** Row leaves the app (mail, browser): open glyph and link role. */
  external?: boolean;
  /** Hairline above the row, for stacked rows in one card. */
  divider?: boolean;
  onPress: () => void;
  testID?: string;
}) {
  const t = useTokens();
  return (
    <Row
      inCard
      lead={<Ionicons name={icon} size={t.iconSize.md} color={t.colors.text.secondary} />}
      name={title}
      second={hint}
      opens={external ? 'web' : 'page'}
      divider={divider}
      onPress={onPress}
      testID={testID}
    />
  );
}
