import { describe, it, expect } from 'vitest';
import { read } from '../__tests__/read-source';

// Source-level guards: mobile tests run in plain node with no RN render harness.
describe('festival status card switch', () => {
  it('root gates the ongoing card on the device-local pref', () => {
    expect(read('app/_layout.tsx')).toContain('useOngoingNotification(sessionChecked && !!user && statusCardPref === true)');
  });
  it('account section exposes the switch', () => {
    const src = read('components/AccountNotificationsSection.tsx');
    expect(src).toContain('accessibilityLabel="Festival status card"');
    expect(src).toContain('setStatusCardEnabled(v)');
  });
  it('meeting point form title is a header', () => {
    expect(read('components/CrewMeetingPoints.tsx')).toContain('<Text style={styles.formTitle} accessibilityRole="header">');
  });
});
