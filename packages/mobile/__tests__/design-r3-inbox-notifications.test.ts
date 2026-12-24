import { describe, it, expect } from 'vitest';
import { read } from './read-source';

describe('design sweep r3: inbox and notification settings (mobile)', () => {
  it('announces errors to VoiceOver, which ignores accessibilityLiveRegion', () => {
    const hook = read('hooks/useAnnounce.ts');
    expect(hook).toContain('AccessibilityInfo.announceForAccessibility(message)');
    expect(read('app/inbox.tsx')).toContain('useAnnounce(');
    for (const f of ['components/AccountNotificationsSection.tsx', 'components/AccountNotificationPrefsSection.tsx']) {
      expect(read(f)).toContain('useAnnounceIos(');
    }
  });

  it('waits for the first prefs load or error before showing switches', () => {
    expect(read('components/AccountNotificationPrefsSection.tsx')).toContain('const showSkeleton = !loaded && !storeError;');
  });

  it('only promises SOS when push is on', () => {
    const src = read('components/AccountNotificationsSection.tsx');
    expect(src).toContain("registered ? 'Always on' : 'Only while Festie is open. Turn on push to get it any time.'");
    expect(src).not.toContain('accessibilityLabel="SOS from your crew: always on"');
  });

  it('uses the shared quiet-hours hint', () => {
    const src = read('components/AccountNotificationPrefsSection.tsx');
    expect(src).toContain('quietHoursHint(');
    expect(src).not.toContain('Mutes everything except SOS');
  });

  it('the inbox has the settings control, no footer, and matches web row affordances', () => {
    const src = read('app/inbox.tsx');
    expect(src).toContain('NOTIFICATION_SETTINGS_LABEL');
    expect(src).toMatch(/headerRight: \(\) => \(\s*<AppPressable\s+onPress=\{settingsAction\.onPress\}/);
    expect(src).toContain('accessibilityLabel={settingsAction.label}');
    expect(src).not.toContain('ListFooterComponent');
    expect(src).toContain('chevron-forward');
    expect(src).toContain('rowTitleRead');
    // The sliders glyph opens list filters elsewhere, so above a list it would read as a filter.
    expect(src).toContain('name="settings-outline"');
    expect(src).not.toContain('options-outline');
    expect(src).toContain("chevron: { alignSelf: 'center' }");
  });
});
