import type { StyleProp, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTokens } from '../../hooks/useTokens';
import AppPressable from '../AppPressable';
import { useStyles } from './styles';

/** Close affordance for the modal header. */
export default function CloseButton({ onPress, style }: { onPress: () => void; style?: StyleProp<ViewStyle> }) {
  const t = useTokens();
  const styles = useStyles();
  return (
    <AppPressable
      style={[styles.headerButton, style]}
      onPress={onPress}
      borderless
      accessibilityRole="button"
      accessibilityLabel="Close detail"
      testID="set-sheet-close"
      hitSlop={8}
    >
      <Ionicons name="close" size={t.iconSize.md} color={t.colors.text.secondary} />
    </AppPressable>
  );
}
