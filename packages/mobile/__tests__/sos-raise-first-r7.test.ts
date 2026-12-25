import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  alert: vi.fn(),
  showToast: vi.fn(),
  raiseSos: vi.fn(),
  updateSosLocation: vi.fn(),
  resolveSeedPosition: vi.fn(),
  resolveSosPosition: vi.fn(),
  setRaising: vi.fn(),
}));

// No React renderer in this node harness: the hooks collapse to plain values.
vi.mock('react', () => ({
  useCallback: (fn: unknown) => fn,
  useRef: (v: unknown) => ({ current: v }),
  useState: (v: unknown) => [v, h.setRaising],
}));
vi.mock('react-native', () => ({ Alert: { alert: h.alert } }));
vi.mock('expo-location', () => ({
  Accuracy: { Balanced: 3 },
  requestForegroundPermissionsAsync: vi.fn(),
  getLastKnownPositionAsync: vi.fn(),
  getCurrentPositionAsync: vi.fn(),
}));
vi.mock('@festie/shared/services', () => ({
  isApiClientError: (err: object) => 'status' in err,
  raiseSos: h.raiseSos,
  updateSosLocation: h.updateSosLocation,
  sosErrorMessage: () => 'send failed',
}));
vi.mock('@festie/shared/stores', () => ({ useUIStore: { getState: () => ({ showToast: h.showToast }) } }));
vi.mock('../hooks/sosPosition', () => ({
  resolveSeedPosition: h.resolveSeedPosition,
  resolveSosPosition: h.resolveSosPosition,
}));
vi.mock('../hooks/useHaptics', () => ({ useHaptics: () => ({ heavy: vi.fn() }) }));

const { useSosRaise } = await import('../hooks/useSosRaise');

const seed = { lat: 1, lng: 2, capturedAt: '2026-06-06T12:00:00.000Z' };
const fresh = { lat: 3, lng: 4, capturedAt: '2026-06-06T12:00:05.000Z' };
type Button = { text: string; onPress?: () => void };
const pressSend = (confirmRaise: () => void) => {
  confirmRaise();
  (h.alert.mock.calls.at(-1)![2] as Button[]).find((b) => b.text === 'Send SOS')!.onPress!();
};

beforeEach(() => {
  vi.clearAllMocks();
  h.raiseSos.mockResolvedValue(undefined);
  h.updateSosLocation.mockResolvedValue(undefined);
  h.resolveSeedPosition.mockResolvedValue(undefined);
  h.resolveSosPosition.mockResolvedValue(fresh);
});

describe('SOS first, location after (R4-124)', () => {
  it('raises before the permission prompt and fresh fix resolve', async () => {
    let finishFix!: (p: typeof fresh) => void;
    h.resolveSosPosition.mockReturnValue(new Promise((r) => (finishFix = r)));
    pressSend(useSosRaise('c1').confirmRaise);
    await vi.waitFor(() => expect(h.raiseSos).toHaveBeenCalledWith('c1', {}));
    await vi.waitFor(() => expect(h.resolveSosPosition).toHaveBeenCalled());
    expect(h.updateSosLocation).not.toHaveBeenCalled();
    expect(h.showToast).toHaveBeenCalledWith('SOS sent. Adding your location…', { kind: 'success' });
    finishFix(fresh);
    await vi.waitFor(() => expect(h.updateSosLocation).toHaveBeenCalledWith('c1', fresh));
    expect(h.raiseSos.mock.invocationCallOrder[0]).toBeLessThan(h.updateSosLocation.mock.invocationCallOrder[0]!);
  });

  it('sends a cached seed with the raise and skips the update when no fresher fix arrives', async () => {
    h.resolveSeedPosition.mockResolvedValue(seed);
    h.resolveSosPosition.mockResolvedValue(seed);
    pressSend(useSosRaise('c1').confirmRaise);
    await vi.waitFor(() => expect(h.raiseSos).toHaveBeenCalledWith('c1', { position: seed }));
    await vi.waitFor(() => expect(h.resolveSosPosition).toHaveBeenCalled());
    await Promise.resolve();
    expect(h.updateSosLocation).not.toHaveBeenCalled();
    expect(h.alert).toHaveBeenCalledTimes(1);
  });

  it('says so only when no location ever arrives', async () => {
    h.resolveSosPosition.mockResolvedValue(undefined);
    pressSend(useSosRaise('c1').confirmRaise);
    await vi.waitFor(() => expect(h.alert).toHaveBeenLastCalledWith('SOS sent without your location', expect.any(String)));
    expect(h.updateSosLocation).not.toHaveBeenCalled();
  });

  it('says so when the late update fails and no seed went out', async () => {
    h.updateSosLocation.mockRejectedValue(new Error('offline'));
    pressSend(useSosRaise('c1').confirmRaise);
    await vi.waitFor(() => expect(h.alert).toHaveBeenLastCalledWith('SOS sent without your location', expect.any(String)));
  });

  it('does not look for a location when the raise fails', async () => {
    h.raiseSos.mockRejectedValue(new Error('offline'));
    pressSend(useSosRaise('c1').confirmRaise);
    await vi.waitFor(() => expect(h.alert).toHaveBeenLastCalledWith('SOS not sent', 'send failed'));
    expect(h.resolveSosPosition).not.toHaveBeenCalled();
  });
});
