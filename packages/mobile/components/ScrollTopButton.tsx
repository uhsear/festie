import { Ionicons } from '@expo/vector-icons';
import AppPressable from './AppPressable';
import { useStyles } from './schedule/styles';
import { useTokens } from '../hooks/useTokens';

interface ScrollTopButtonProps {
  bottom: number;
  right: number;
  /** Spoken name; the button shows only an arrow. */
  label: string;
  onPress: () => void;
}

/** Quiet round button over a long list. Pair it with useScrollTopReveal, which says when to show it. */
export default function ScrollTopButton({ bottom, right, label, onPress }: ScrollTopButtonProps) {
  const styles = useStyles();
  const t = useTokens();
  return (
    <AppPressable
      style={[styles.scrollTopButton, { bottom, right }]}
      onPress={onPress}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Ionicons name="arrow-up" size={t.iconSize.md} color={t.colors.text.primary} />
    </AppPressable>
  );
}
