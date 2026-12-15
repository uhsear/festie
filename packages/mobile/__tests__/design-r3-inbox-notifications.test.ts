import { describe, it, expect } from 'vitest';
import { read } from './read-source';

describe('design sweep r3: inbox and notification settings (mobile)', () => {
  it('announces errors to VoiceOver, which ignores accessibilityLiveRegion', () => {
    const hook = read('hooks/useAnnounce.ts');
    expect(hook).toContain('AccessibilityInfo.announceForAccessibility(message)');
    for (const f of ['app/inbox.tsx', 'components/AccountNotificationsSection.tsx', 'components/AccountNotificationPrefsSection.tsx']) {
      expect(read(f)).toContain('useAnnounce(');
    }
  });

  it('waits for the first prefs load or error before showing switches', () => {
    expect(read('components/AccountNotificationPrefsSection.tsx')).toContain('const showSkeleton = !loaded && !storeError;');
  });

  it('only promises SOS when push is on', () => {
    const src = read('components/AccountNotificationPrefsSection.tsx');
    expect(src).toContain("pushOn ? 'Always on' : 'Needs push notifications'");
    expect(src).not.toContain('accessibilityLabel="SOS from your crew: always on"');
  });

  it('uses the shared quiet-hours hint', () => {
    const src = read('components/AccountNotificationPrefsSection.tsx');
    expect(src).toContain('quietHoursHint(');
    expect(src).not.toContain('Mutes everything except SOS');
  });

  it('does not repeat the visible hint as an accessibilityHint on a switch', () => {
    expect(read('components/AccountNotificationsSection.tsx')).not.toContain('accessibilityHint');
    expect(read('components/AccountNotificationPrefsSection.tsx')).not.toContain('accessibilityHint');
  });

  it('the inbox links to settings, keeps its footnote and matches web row affordances', () => {
    const src = read('app/inbox.tsx');
    expect(src).toContain('NOTIFICATION_SETTINGS_LABEL');
    expect(src).toContain('ListFooterComponent={loaded ?');
    expect(src).toContain('chevron-forward');
    expect(src).toContain('rowTitleRead');
  });
});
