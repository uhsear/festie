// Source-level guards: sign-out must drop the push token before the session is revoked.
import { read } from './read-source';


describe('sign-out push cleanup (source-level guards)', () => {
  it('unregisterPushOnSignOut deletes the token, clears keys and cancels reminders', () => {
    const src = read('hooks/useMobilePush.ts');
    const fn = src.slice(src.indexOf('export async function unregisterPushOnSignOut'), src.indexOf('Notifications.setNotificationHandler'));
    expect(fn).toContain("api.delete('/notifications/token'");
    expect(fn).toContain('removeMany([TOKEN_KEY, LOCAL_FESTIVAL_KEY, LOCAL_COVERS_KEY])');
    expect(fn).toContain('cancelAllScheduledNotificationsAsync()');
  });

  it('handleLogout unregisters before logout() revokes the session', () => {
    const src = read('app/(tabs)/account.tsx');
    const body = src.slice(src.indexOf('const handleLogout'));
    expect(body.indexOf('await unregisterPushOnSignOut()')).toBeGreaterThan(-1);
    expect(body.indexOf('await unregisterPushOnSignOut()')).toBeLessThan(body.indexOf('await logout()'));
  });
});

describe('push cleanup on delete and forced sign-out (source-level guards)', () => {
  it('account deletion unregisters push before navigating away', () => {
    const src = read('app/(tabs)/account.tsx');
    const body = src.slice(src.indexOf('onDeleted={'));
    expect(body.indexOf('void unregisterPushOnSignOut()')).toBeGreaterThan(-1);
    expect(body.indexOf('void unregisterPushOnSignOut()')).toBeLessThan(body.indexOf("router.replace('/(auth)/login')"));
  });

  it('onUnauthorized rethrows a transient refresh failure before logout() so the session and queue survive', () => {
    const src = read('app/_layout.tsx');
    const body = src.slice(src.indexOf('onUnauthorized'));
    expect(body.indexOf('if (isTransientAuthError(err)) throw err')).toBeGreaterThan(-1);
    expect(body.indexOf('if (isTransientAuthError(err)) throw err')).toBeLessThan(body.indexOf('.logout()'));
  });

  it('onUnauthorized resets on-device reminders after logout() and keeps the push token', () => {
    const src = read('app/_layout.tsx');
    const body = src.slice(src.indexOf('onUnauthorized'));
    expect(body.indexOf('await resetRemindersOnForcedSignOut()')).toBeGreaterThan(body.indexOf('.logout()'));
    expect(src).not.toContain('unregisterPushOnSignOut');
  });

  it('the app renews its session after the launch check and on each return, only while in front', () => {
    const src = read('app/_layout.tsx');
    expect(src).toContain("if (AppState.currentState === 'active') void renewAgingSession();");
    expect(src).toContain('void checkSession().then(renew);');
    expect(src).toContain("AppState.addEventListener('change', renew)");
  });
});
