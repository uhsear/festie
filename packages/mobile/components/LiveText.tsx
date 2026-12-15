import { useEffect } from 'react';
import { AccessibilityInfo, Platform, Text, type TextProps } from 'react-native';

/**
 * Inline message that screen readers announce on both platforms. React Native applies
 * `accessibilityLiveRegion` on Android only, so iOS VoiceOver needs `accessibilityRole="alert"`
 * for errors and an explicit announcement for text that appears after an action ("Saved").
 */
export default function LiveText({
  kind = 'error',
  children,
  ...rest
}: TextProps & { kind?: 'error' | 'status' }) {
  const message = typeof children === 'string' ? children : null;
  useEffect(() => {
    if (Platform.OS === 'ios' && message) AccessibilityInfo.announceForAccessibility(message);
  }, [message]);
  return (
    <Text accessibilityRole={kind === 'error' ? 'alert' : undefined} accessibilityLiveRegion="polite" {...rest}>
      {children}
    </Text>
  );
}
