import { describe, it, expect } from 'vitest';
import { describeError } from './errorCopy';

function apiError(status: number, extra: Record<string, unknown> = {}) {
  return Object.assign(new Error('raw-secret'), { status, ...extra });
}

describe('describeError', () => {
  it('names an unreachable server "Can\'t reach Festie" when the device is online', () => {
    expect(describeError(apiError(0, { isNetworkError: true })).heading).toBe("Can't reach Festie");
  });
  it('says offline when the device has no connection', () => {
    expect(describeError(apiError(0), { offline: true }).heading).toBe("You're offline");
  });
  it('shows the offline wording for any error while offline', () => {
    const d = describeError(new Error('boom'), { offline: true });
    expect(d.kind).toBe('network');
    expect(d.heading).toBe("You're offline");
  });
  it('tells the user to try again, not only to reload, for a generic error', () => {
    const d = describeError(new Error('boom'));
    expect(d.kind).toBe('generic');
    expect(d.description).toBe('Try again. If it keeps happening, reload the page.');
  });
  it('includes the reference code for a server error and never the raw message', () => {
    const d = describeError(apiError(500, { code: 'E123' }));
    expect(d.description).toContain('ref: E123');
    expect(d.description).not.toContain('raw-secret');
  });
  it('treats a failed route chunk as an update only while online', () => {
    const err = new TypeError('Failed to fetch dynamically imported module: /a.js');
    expect(describeError(err).kind).toBe('update');
    expect(describeError(err, { offline: true }).kind).toBe('network');
  });
});
