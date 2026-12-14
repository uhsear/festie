import { describe, expect, it } from 'vitest';
import { read } from './read-source';


describe('T6 mobile notification settings', () => {
  const prefs = read('components/AccountNotificationPrefsSection.tsx');
  it('uses the shared rows and topics hook, and never dims rows', () => {
    expect(prefs).toContain('visibleNotificationRows');
    expect(prefs).toContain('useNotificationTopics');
    expect(prefs).not.toContain('opacity: 0.5');
  });
  it('toasts a failed save, keeps quiet-hour chips at 44pt and picks quiet-hour times from 15-minute steps instead of free text', () => {
    expect(prefs).toContain("Couldn't update notification setting. Try again.");
    expect(prefs).toContain('minHeight: 44');
    expect(prefs).toContain('options={timeOptions(startText)}');
    expect(prefs).not.toContain('TimeField');
    expect(prefs).toContain('<Button label="Try again" variant="ghost" onPress={onRetry} />');
    expect(read('components/admin/AdminFields.tsx')).toContain('required = false');
  });
  it('warns that the calendar link is a bearer link and offers sharing it', () => {
    const calendar = read('hooks/usePicksCalendar.ts');
    expect(calendar).toContain('CALENDAR_LINK_COPY.privacy');
    expect(calendar).toContain('Share.share');
  });
  it('maps raw push-registration failures to plain copy', () => {
    const push = read('hooks/useMobilePush.ts');
    expect(push).toMatch(/mapErrorToUserMessage\(isApiClientError\(err\) \? err : null, "Couldn't enable/);
    expect(push).toMatch(/mapErrorToUserMessage\(isApiClientError\(err\) \? err : null, "Couldn't disable/);
  });
  it('opens system settings when permission is denied', () => {
    expect(read('components/AccountNotificationsSection.tsx')).toContain('Linking.openSettings');
  });
});
