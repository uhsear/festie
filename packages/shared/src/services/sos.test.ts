import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { clearCrewSos, raiseSos, sosErrorMessage, toSosPosition, updateSosLocation } from './sos';
import { api, ApiClientError } from './api';
import { useAuthStore } from '../stores/authStore';
import { useLiveLocationStore } from '../stores/liveLocationStore';
import type { SosEntry } from '../types';

vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  api: { get: vi.fn(), post: vi.fn() },
}));

const sos = (userId: string): SosEntry => ({
  crewId: 'c1',
  userId,
  username: userId,
  raisedAt: '2026-06-06T12:00:00.000Z',
});

describe('clearCrewSos', () => {
  beforeEach(() => {
    vi.mocked(api.post).mockReset();
    useLiveLocationStore.getState().reset();
    useLiveLocationStore.setState({ crewId: 'c1' });
    useLiveLocationStore.getState().applySos(sos('u1'));
    useLiveLocationStore.getState().applySos(sos('u2'));
  });

  it('posts the raiser and clears that SOS', async () => {
    vi.mocked(api.post).mockResolvedValueOnce({});
    await clearCrewSos('c1', 'u1');
    expect(api.post).toHaveBeenCalledWith('/crews/c1/sos/clear', { raiserId: 'u1' });
    expect(Object.keys(useLiveLocationStore.getState().sosByUser)).toEqual(['u2']);
  });

  it('treats 409 as success and clears the store', async () => {
    vi.mocked(api.post).mockRejectedValueOnce(new ApiClientError('conflict', 409));
    await expect(clearCrewSos('c1', 'u1')).resolves.toBeUndefined();
    expect(Object.keys(useLiveLocationStore.getState().sosByUser)).toEqual(['u2']);
  });

  it('re-throws a 500 and leaves the store unchanged', async () => {
    vi.mocked(api.post).mockRejectedValueOnce(new ApiClientError('boom', 500));
    await expect(clearCrewSos('c1', 'u1')).rejects.toThrow('boom');
    expect(Object.keys(useLiveLocationStore.getState().sosByUser).sort()).toEqual(['u1', 'u2']);
  });
});

describe('raiseSos', () => {
  const lost = new ApiClientError('Failed to fetch', 0, undefined, undefined, true);

  afterEach(() => {
    vi.restoreAllMocks();
    useAuthStore.setState({ user: null });
  });
  beforeEach(() => {
    vi.mocked(api.post).mockReset();
    vi.mocked(api.get).mockReset();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    useAuthStore.setState({ user: { id: 'me' } as never });
    useLiveLocationStore.getState().reset();
    useLiveLocationStore.setState({ crewId: 'c1' });
  });

  it('is sent when the server says so, with no second request', async () => {
    vi.mocked(api.post).mockResolvedValueOnce({});
    await expect(raiseSos('c1', { message: 'help' })).resolves.toBe('sent');
    expect(api.post).toHaveBeenCalledWith('/crews/c1/sos', { message: 'help' });
    expect(api.get).not.toHaveBeenCalled();
  });

  it.each([
    ['no answer', lost],
    ['an unreadable answer', new ApiClientError('Unexpected server response.', 200)],
    ['a gateway timeout', new ApiClientError('x', 504)],
  ])('is sent when only the answer is lost: %s', async (_name, err) => {
    vi.mocked(api.post).mockRejectedValueOnce(err);
    vi.mocked(api.get).mockResolvedValueOnce({ sos: [sos('u2'), sos('me')] });
    await expect(raiseSos('c1', {})).resolves.toBe('sent');
    expect(Object.keys(useLiveLocationStore.getState().sosByUser)).toEqual(['me']);
  });

  it('trusts an own SOS that the live event already delivered', async () => {
    vi.mocked(api.post).mockRejectedValueOnce(lost);
    useLiveLocationStore.getState().applySos(sos('me'));
    await expect(raiseSos('c1', {})).resolves.toBe('sent');
    expect(api.get).not.toHaveBeenCalled();
  });

  it('says NOT sent only when the server shows no own SOS', async () => {
    vi.mocked(api.post).mockRejectedValueOnce(lost);
    vi.mocked(api.get).mockResolvedValueOnce({ sos: [sos('u2')] });
    const err = await raiseSos('c1', {}).catch((e: unknown) => e);
    expect(sosErrorMessage(err, 'send')).toBe('Your SOS was NOT sent. Call or message your crew directly, then try again.');
  });

  it.each([lost, new ApiClientError('x', 502)])('claims nothing when the check fails too', async (first) => {
    vi.mocked(api.post).mockRejectedValueOnce(first);
    vi.mocked(api.get).mockRejectedValueOnce(lost);
    const err = await raiseSos('c1', {}).catch((e: unknown) => e);
    expect(err).toMatchObject({ isNetworkError: true });
    expect(sosErrorMessage(err, 'send')).toMatch(/cannot tell if your SOS was sent/);
  });

  it('a 429 is "active" only while the own SOS is showing', async () => {
    const limited = new ApiClientError('You just sent an SOS. Wait 10 seconds before sending another.', 429, undefined, '10');
    vi.mocked(api.post).mockRejectedValue(limited);
    vi.mocked(api.get).mockResolvedValueOnce({ sos: [sos('me')] });
    await expect(raiseSos('c1', {})).resolves.toBe('active');
    useLiveLocationStore.getState().clearSos('me');
    vi.mocked(api.get).mockResolvedValueOnce({ sos: [] });
    await expect(raiseSos('c1', {})).rejects.toBe(limited);
  });

  it('passes a refusal on without a check', async () => {
    const refused = new ApiClientError('x', 403);
    vi.mocked(api.post).mockRejectedValueOnce(refused);
    await expect(raiseSos('c1', {})).rejects.toBe(refused);
    expect(api.get).not.toHaveBeenCalled();
  });
});

describe('sosErrorMessage', () => {
  const err = (status: number, network = false) => new ApiClientError('x', status, undefined, undefined, network);

  it('no network', () => {
    expect(sosErrorMessage(err(0, true), 'send')).toBe(
      'No signal — we cannot tell if your SOS was sent. Use your phone or radio to reach your crew directly.',
    );
    expect(sosErrorMessage(err(0, true), 'clear')).toBe(
      'No signal — the SOS is still showing. Try again when you have signal.',
    );
  });

  it('429 on send', () => {
    expect(sosErrorMessage(err(429), 'send')).toBe('This SOS was NOT sent. Wait a moment, then send it again.');
    const timed = new ApiClientError('x', 429, undefined, '10');
    expect(sosErrorMessage(timed, 'send')).toBe('This SOS was NOT sent. Wait 10 seconds, then send it again.');
    const lastSecond = new ApiClientError('x', 429, undefined, '1');
    expect(sosErrorMessage(lastSecond, 'send')).toBe('This SOS was NOT sent. Wait 1 second, then send it again.');
  });

  it('429 from the general request limit does not claim that an SOS was sent', () => {
    const limited = Object.assign(err(429), { message: 'Too many requests' });
    expect(sosErrorMessage(limited, 'send')).toBe('Too many tries. This SOS was NOT sent. Call or message your crew directly.');
  });

  it('503', () => {
    expect(sosErrorMessage(err(503), 'send')).toBe('SOS is turned off right now. Call or message your crew directly.');
    expect(sosErrorMessage(err(503), 'clear')).toBe('SOS is turned off right now.');
  });

  it('403', () => {
    expect(sosErrorMessage(err(403), 'send')).toBe("You're not in this crew any more, so your SOS was not sent.");
    expect(sosErrorMessage(err(403), 'clear')).toBe("You're not in this crew any more.");
  });

  it('any other failed send says the SOS was not sent and to reach the crew directly', () => {
    const notSent = 'Your SOS was NOT sent. Call or message your crew directly, then try again.';
    expect(sosErrorMessage(err(500), 'send')).toBe(notSent);
    expect(sosErrorMessage(err(502), 'send')).toBe(notSent);
    expect(sosErrorMessage('weird', 'send')).toBe(notSent);
  });

  it('any other failed clear maps through the shared mapper', () => {
    expect(sosErrorMessage(err(500), 'clear')).toBe('Something went wrong on our side. Try again in a minute.');
    expect(sosErrorMessage('weird', 'clear')).toBe('Could not clear the SOS. Try again.');
  });
});

describe('toSosPosition', () => {
  it('maps a geolocation fix to the SOS wire position', () => {
    expect(
      toSosPosition({ coords: { latitude: 1.5, longitude: -2.5, accuracy: 12 }, timestamp: 0 }),
    ).toEqual({ lat: 1.5, lng: -2.5, accuracy: 12, capturedAt: '1970-01-01T00:00:00.000Z' });
  });

  it('drops a null accuracy', () => {
    const out = toSosPosition({ coords: { latitude: 0, longitude: 0, accuracy: null }, timestamp: 0 });
    expect(out.accuracy).toBeUndefined();
  });
});

describe('updateSosLocation', () => {
  it('posts the late fix to the location route', async () => {
    vi.mocked(api.post).mockResolvedValueOnce({});
    const position = { lat: 1, lng: 2, capturedAt: '2026-06-06T12:00:00.000Z' };
    await updateSosLocation('c1', position);
    expect(api.post).toHaveBeenCalledWith('/crews/c1/sos/location', { position });
  });
});
