import { describe, expect, it } from 'vitest';
import { reminderDeliveryState } from './reminderDeliveryState';

const push = { checking: false, permissionState: 'granted' as const, unsupportedReason: null, subscribed: true };

describe('reminderDeliveryState', () => {
  it('reports nothing while the subscription is still unknown', () => {
    expect(reminderDeliveryState({ ...push, checking: true, subscribed: false }, true, false)).toBeNull();
  });

  it('reads the subscription once it is known', () => {
    expect(reminderDeliveryState(push, true, true)).toBeNull();
    expect(reminderDeliveryState({ ...push, subscribed: false }, true, true)).toBe('not-subscribed');
  });

  it('tells an iPhone that needs the Home Screen install apart from an unsupported browser', () => {
    const off = { ...push, permissionState: 'unsupported' as const, subscribed: false };
    expect(reminderDeliveryState({ ...off, unsupportedReason: 'ios-needs-install' }, true, true)).toBe('ios-needs-install');
    expect(reminderDeliveryState({ ...off, unsupportedReason: 'browser' }, true, true)).toBe('unsupported');
    expect(reminderDeliveryState({ ...off, unsupportedReason: 'not-configured' }, true, true)).toBe('unsupported');
  });

  it('passes the reminder and the preference through', () => {
    expect(reminderDeliveryState(push, false, false)).toBeNull();
    expect(reminderDeliveryState(push, true, false)).toBe('pref-off');
  });
});
