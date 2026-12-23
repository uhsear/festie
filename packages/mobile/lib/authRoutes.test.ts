import { isAdminRouteBlocked, isGuestBlocked, ORGANIZER_ADMIN_ROUTES } from './authRoutes';

describe('isGuestBlocked', () => {
  it.each([['wrap'], ['rate'], ['caught'], ['crew-plan'], ['crew-compare'], ['admin'], ['manage'], ['inbox'], ['settings', '[section]'], ['(tabs)', 'account']])(
    'blocks %j',
    (...segments) => {
      expect(isGuestBlocked(segments)).toBe(true);
    },
  );

  it.each([['(tabs)', 'picks'], ['(tabs)', 'crew'], ['(tabs)'], ['set', '[setId]'], ['festival-mode']])(
    'allows %j',
    (...segments) => {
      expect(isGuestBlocked(segments)).toBe(false);
    },
  );
});

describe('isAdminRouteBlocked', () => {
  it('lets an admin through everywhere', () => {
    expect(isAdminRouteBlocked(['admin', 'users'], undefined, true, true)).toBe(false);
  });

  it.each([['users'], ['festival-links'], ['festival-edit']])('blocks a non-admin on admin/%s without scope', (route) => {
    expect(isAdminRouteBlocked(['admin', route], undefined, false, true)).toBe(true);
  });

  it.each(ORGANIZER_ADMIN_ROUTES)('allows a non-admin on admin/%s with scope=manage', (route) => {
    expect(isAdminRouteBlocked(['admin', route], 'manage', false, true)).toBe(false);
  });

  it('keeps other admin routes blocked even with scope=manage', () => {
    expect(isAdminRouteBlocked(['admin', 'users'], 'manage', false, true)).toBe(true);
  });

  it('ignores non-admin segments and guests', () => {
    expect(isAdminRouteBlocked(['(tabs)'], undefined, false, true)).toBe(false);
    expect(isAdminRouteBlocked(['admin', 'users'], undefined, false, false)).toBe(false);
  });
});
