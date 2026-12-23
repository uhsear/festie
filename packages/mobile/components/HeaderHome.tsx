import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Platform } from 'react-native';
import AppPressable from './AppPressable';
import { useTokens } from '../hooks/useTokens';

/** The header's way out of a screen that a link opened first, where there is nothing to go back to. */
export default function HeaderHome() {
  const t = useTokens();
  return (
    <AppPressable
      onPress={() => router.replace('/')}
      accessibilityRole="button"
      accessibilityLabel="Back to Lineup"
      hitSlop={8}
      style={{ minWidth: 44, minHeight: 44, justifyContent: 'center' }}
      borderless
    >
      <Ionicons name={Platform.OS === 'ios' ? 'chevron-back' : 'arrow-back'} size={t.iconSize.lg} color={t.colors.text.primary} />
    </AppPressable>
  );
}
