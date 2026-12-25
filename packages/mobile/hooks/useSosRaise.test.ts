import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  alert: vi.fn(),
  showToast: vi.fn(),
  heavy: vi.fn(),
  setRaising: vi.fn(),
  raiseSos: vi.fn(),
  sosErrorMessage: vi.fn(),
  resolveSeedPosition: vi.fn(),
  resolveSosPosition: vi.fn(),
  updateSosLocation: vi.fn(),
}));

// No React renderer in this node harness: the hooks collapse to plain values so
// the hook body runs once and its returned callbacks can be called directly.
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
  sosErrorMessage: h.sosErrorMessage,
}));
vi.mock('@festie/shared/stores', () => ({ useUIStore: { getState: () => ({ showToast: h.showToast }) } }));
vi.mock('./sosPosition', () => ({ resolveSeedPosition: h.resolveSeedPosition, resolveSosPosition: h.resolveSosPosition }));
vi.mock('./useHaptics', () => ({ useHaptics: () => ({ heavy: h.heavy }) }));

const { useSosRaise } = await import('./useSosRaise');

const fix = { lat: 1, lng: 2, accuracy: 5, capturedAt: '2026-06-06T12:00:00.000Z' };
type Button = { text: string; style?: string; onPress?: () => void };
const sendButton = (call = 0): Button => (h.alert.mock.calls[call]![2] as Button[]).find((b) => b.text === 'Send SOS')!;
const settled = () => vi.waitFor(() => expect(h.setRaising).toHaveBeenLastCalledWith(false));

beforeEach(() => {
  vi.clearAllMocks();
  h.raiseSos.mockResolvedValue(undefined);
  h.sosErrorMessage.mockReturnValue('send failed');
  h.updateSosLocation.mockResolvedValue(undefined);
  h.resolveSeedPosition.mockResolvedValue(fix);
  h.resolveSosPosition.mockResolvedValue(fix);
});

describe('useSosRaise', () => {
  it('confirmRaise opens a destructive confirm and sends nothing until the user accepts', () => {
    useSosRaise('c1').confirmRaise();
    expect(h.alert).toHaveBeenCalledTimes(1);
    const buttons = h.alert.mock.calls[0]![2] as Button[];
    expect(buttons.find((b) => b.text === 'Cancel')).toMatchObject({ style: 'cancel' });
    expect(sendButton()).toMatchObject({ style: 'destructive' });
    expect(h.raiseSos).not.toHaveBeenCalled();
  });

  it('does nothing without a crew', () => {
    useSosRaise(null).confirmRaise();
    expect(h.alert).not.toHaveBeenCalled();
    expect(h.raiseSos).not.toHaveBeenCalled();
  });

  it('raises with the cached seed, buzzes, and toasts that the location is being added', async () => {
    useSosRaise('c1').confirmRaise();
    sendButton().onPress!();
    await settled();
    expect(h.heavy).toHaveBeenCalledTimes(1);
    expect(h.raiseSos).toHaveBeenCalledWith('c1', { position: fix });
    expect(h.showToast).toHaveBeenCalledWith('SOS sent. Adding your location…', { kind: 'success' });
    expect(h.setRaising.mock.calls).toEqual([[true], [false]]);
  });

  it('names the crew in the question and on the button, with its festival when another one is selected', async () => {
    useSosRaise('c1', { name: 'Old gang', festivalName: 'Old fest' }).confirmRaise();
    expect(h.alert.mock.calls[0]![0]).toBe('Send an SOS to Old gang (Old fest)?');
    const send = (h.alert.mock.calls[0]![2] as Button[]).find((b) => b.style === 'destructive')!;
    expect(send.text).toBe('Send SOS to Old gang');
    send.onPress!();
    await settled();
    expect(h.raiseSos).toHaveBeenCalledWith('c1', { position: fix });
  });

  it('still raises at once, without a position, when there is no cached fix', async () => {
    h.resolveSeedPosition.mockResolvedValue(undefined);
    h.resolveSosPosition.mockResolvedValue(undefined);
    useSosRaise('c1').confirmRaise();
    sendButton().onPress!();
    await settled();
    expect(h.raiseSos).toHaveBeenCalledWith('c1', {});
    await vi.waitFor(() => expect(h.alert).toHaveBeenLastCalledWith('SOS sent without your location', expect.any(String)));
  });

  it('still raises when the seed lookup throws', async () => {
    h.resolveSeedPosition.mockRejectedValue(new Error('gps'));
    useSosRaise('c1').confirmRaise();
    sendButton().onPress!();
    await settled();
    expect(h.raiseSos).toHaveBeenCalledWith('c1', {});
  });

  it('surfaces a failed send and clears the raising flag', async () => {
    h.raiseSos.mockRejectedValue(new Error('offline'));
    useSosRaise('c1').confirmRaise();
    sendButton().onPress!();
    await settled();
    expect(h.sosErrorMessage).toHaveBeenCalledWith(expect.any(Error), 'send');
    expect(h.alert).toHaveBeenLastCalledWith('SOS not sent', 'send failed');
    expect(h.showToast).not.toHaveBeenCalled();
  });

  it('does not claim "not sent" when nobody can tell', async () => {
    h.raiseSos.mockRejectedValue({ status: 0, isNetworkError: true });
    useSosRaise('c1').confirmRaise();
    sendButton().onPress!();
    await settled();
    expect(h.alert).toHaveBeenLastCalledWith('SOS not confirmed', 'send failed');
  });

  it('with an SOS already active says so and adds the location to it, also when a cached fix was refused with the new one', async () => {
    h.raiseSos.mockResolvedValue('active');
    useSosRaise('c1').confirmRaise();
    sendButton().onPress!();
    await settled();
    expect(h.showToast).toHaveBeenCalledWith('You just sent an SOS. Wait a moment before sending another.', { kind: 'warning' });
    await vi.waitFor(() => expect(h.updateSosLocation).toHaveBeenCalledWith('c1', fix));
    expect(h.showToast).not.toHaveBeenCalledWith('SOS sent. Adding your location…', expect.anything());
  });

  it('ignores a second confirm while a raise is in flight, then allows another', async () => {
    let release!: () => void;
    h.raiseSos.mockReturnValue(new Promise<void>((r) => (release = r)));
    const { confirmRaise } = useSosRaise('c1');
    confirmRaise();
    confirmRaise();
    const first = sendButton(0);
    const second = sendButton(1);
    first.onPress!();
    second.onPress!();
    await vi.waitFor(() => expect(h.raiseSos).toHaveBeenCalledTimes(1));
    release();
    await settled();
    expect(h.raiseSos).toHaveBeenCalledTimes(1);
    h.raiseSos.mockResolvedValue(undefined);
    second.onPress!();
    await vi.waitFor(() => expect(h.raiseSos).toHaveBeenCalledTimes(2));
  });
});
