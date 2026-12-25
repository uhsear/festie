import { expect, it } from 'vitest';
import { ACCOUNT_ROW_LINE } from './accountSettings';

it('says the state of each section in one line, or nothing', () => {
  expect([ACCOUNT_ROW_LINE.account(true), ACCOUNT_ROW_LINE.account(false)]).toEqual(['Confirm your email', null]);
  expect([
    ACCOUNT_ROW_LINE.notifications(true, 15),
    ACCOUNT_ROW_LINE.notifications(true, null),
    ACCOUNT_ROW_LINE.notifications(false, 15),
  ]).toEqual(['On, 15 min before a set', 'On', 'Off on this device']);
  expect([ACCOUNT_ROW_LINE.privacy({ crew: 'Night Owls', until: '9:40 PM' }), ACCOUNT_ROW_LINE.privacy(null)]).toEqual([
    'Night Owls sees where you are until 9:40 PM',
    null,
  ]);
  expect([ACCOUNT_ROW_LINE.offline('5 min ago'), ACCOUNT_ROW_LINE.offline(null)]).toEqual(['Saved 5 min ago', 'Not saved for offline']);
  expect(ACCOUNT_ROW_LINE.appearance('system')).toBe('Same as device');
  expect([ACCOUNT_ROW_LINE.festivals(3), ACCOUNT_ROW_LINE.festivals(0)]).toEqual(['3 so far', null]);
});
