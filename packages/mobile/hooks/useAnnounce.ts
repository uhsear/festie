import { useEffect } from 'react';
import { AccessibilityInfo } from 'react-native';

/**
 * Speaks a message to VoiceOver when it appears. accessibilityLiveRegion is Android-only,
 * so keep it on the visible text for TalkBack and call this for iOS.
 */
export function useAnnounce(message: string | null | undefined): void {
  useEffect(() => {
    if (message) AccessibilityInfo.announceForAccessibility(message);
  }, [message]);
}
