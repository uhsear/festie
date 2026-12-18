import { describe, expect, it, vi } from 'vitest';
import { appStateAction, canAttachWatch, foregroundPermission, shouldResume } from './mapGps';

describe('shouldResume', () => {
  it('resumes for a focused map, foreground app and a requested fix', () => {
    expect(shouldResume({ focused: true, appState: 'active', wantsLocation: true })).toBe(true);
  });

  it('stays off with the map blurred, the app away or no request', () => {
    expect(shouldResume({ focused: false, appState: 'active', wantsLocation: true })).toBe(false);
    expect(shouldResume({ focused: true, appState: 'background', wantsLocation: true })).toBe(false);
    expect(shouldResume({ focused: true, appState: 'active', wantsLocation: false })).toBe(false);
  });
});

describe('appStateAction', () => {
  it('stops on background, resumes on active, keeps the watch on inactive', () => {
    expect(appStateAction('background')).toBe('stop');
    expect(appStateAction('active')).toBe('resume');
    expect(appStateAction('inactive')).toBe('keep');
  });
});

describe('canAttachWatch', () => {
  it('refuses to attach a watch that finished starting after the app went to background', () => {
    expect(canAttachWatch({ focused: true, appState: 'background' })).toBe(false);
    expect(canAttachWatch({ focused: false, appState: 'active' })).toBe(false);
    expect(canAttachWatch({ focused: true, appState: 'active' })).toBe(true);
  });
});

describe('foregroundPermission', () => {
  const denied = { status: 'undetermined', canAskAgain: true };
  it('never prompts on an automatic resume', async () => {
    const api = { get: vi.fn().mockResolvedValue(denied), request: vi.fn() };
    expect((await foregroundPermission(true, api)).status).toBe('undetermined');
    expect(api.request).not.toHaveBeenCalled();
  });

  it('prompts on a user tap', async () => {
    const api = { get: vi.fn(), request: vi.fn().mockResolvedValue({ status: 'granted', canAskAgain: true }) };
    await foregroundPermission(false, api);
    expect(api.request).toHaveBeenCalledTimes(1);
    expect(api.get).not.toHaveBeenCalled();
  });
});
