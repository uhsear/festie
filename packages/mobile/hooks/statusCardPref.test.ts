import { describe, it, expect } from 'vitest';
import { read } from '../__tests__/read-source';

// Source-level guards: mobile tests run in plain node with no RN render harness.
describe('festival status card switch', () => {
  it('root gates the ongoing card on the device-local pref', () => {
    expect(read('app/_layout.tsx')).toContain('useOngoingNotification(sessionChecked && !!user && statusCardPref === true)');
  });
  it('notification settings expose the switch in every load state', () => {
    const src = read('components/AccountNotificationPrefsSection.tsx');
    expect(src).toContain("label: 'Lock screen card'");
    expect(src).toContain("label: 'Pinned set card'");
    expect(src).toContain('label={STATUS_CARD.label}');
    expect(src).toContain('setStatusCardEnabled(v)');
    expect(src).toMatch(/function SettingGroups[\s\S]*?<StatusCardRow \/>/);
    expect(src.match(/<SettingGroups/g)).toHaveLength(3);
  });
  it('meeting point form title is a header', () => {
    expect(read('components/CrewMeetingPoints.tsx')).toContain('<Text style={styles.formTitle} accessibilityRole="header">');
  });
});
