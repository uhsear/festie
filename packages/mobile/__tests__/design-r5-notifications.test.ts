import { describe, it, expect } from 'vitest';
import { read } from './read-source';

describe('design sweep r5: notification preferences (mobile)', () => {
  const prefs = read('components/AccountNotificationPrefsSection.tsx');
  const push = read('components/AccountNotificationsSection.tsx');

  it('disables every preference control while offline and says why once', () => {
    expect(prefs).toContain('useUIStore((s) => s.offlineMode)');
    expect(prefs).toContain('disabled={offlineMode}');
    expect(prefs).toContain('disabled={globalOff || offlineMode}');
    expect(prefs.match(/editable=\{!offlineMode\}/g)).toHaveLength(3);
    expect(prefs.match(/NOTIFICATION_TOPIC_COPY\.updateFailedOffline\}<\/Text>/g)).toHaveLength(1);
  });

  it('never double-announces a message that has a live region', () => {
    for (const src of [prefs, push]) {
      expect(src).toContain('useAnnounceIos(');
      expect(src).not.toMatch(/useAnnounce\(/);
    }
  });

  it('ties each hint to its switch and lets the whole row toggle it', () => {
    const row = read('components/ToggleRow.tsx');
    expect(prefs).toContain('<ToggleRow');
    expect(row).toContain('accessibilityRole="switch"');
    expect(row).toContain('accessibilityHint={hint}');
    expect(row).toContain('onPress={() => onValueChange(!value)}');
    expect(push).toContain('accessibilityRole="switch"');
    expect(push).toContain('accessibilityHint={hint}');
  });
});
