import { useEffect } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

/**
 * Speaks a message to VoiceOver when it appears. accessibilityLiveRegion is Android-only,
 * so keep it on the visible text for TalkBack and call this for iOS.
 */
export function useAnnounce(message: string | null | undefined): void {
  useEffect(() => {
    if (message) AccessibilityInfo.announceForAccessibility(message);
  }, [message]);
}

/**
 * Like useAnnounce, for an element that also has accessibilityLiveRegion: Android reads the live
 * region, so announcing as well makes TalkBack say the message twice. Speaks on iOS only.
 */
export function useAnnounceIos(message: string | null | undefined): void {
  useEffect(() => {
    if (message && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(message);
  }, [message]);
}
