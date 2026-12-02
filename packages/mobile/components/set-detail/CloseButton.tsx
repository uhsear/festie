import { TouchableOpacity, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTokens } from '../../hooks/useTokens';
import { useStyles } from './styles';

/** Close affordance for the modal header. */
export default function CloseButton({ onPress, style }: { onPress: () => void; style?: StyleProp<ViewStyle> }) {
  const t = useTokens();
  const styles = useStyles();
  return (
    <TouchableOpacity
      style={[styles.headerButton, style]}
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel="Close detail"
      testID="set-sheet-close"
      hitSlop={8}
    >
      <Ionicons name="close" size={t.iconSize.md} color={t.colors.text.secondary} />
    </TouchableOpacity>
  );
}
