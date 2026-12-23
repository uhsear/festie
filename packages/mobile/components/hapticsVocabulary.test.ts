import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { vi } from 'vitest';
import { haptic, skipHaptic } from '../hooks/useHaptics';

const h = vi.hoisted(() => ({
  platform: { OS: 'android', Version: 34 },
  setting: { hapticsEnabled: true },
  vibrate: vi.fn(),
  perform: vi.fn((_type: string) => Promise.resolve()),
}));
vi.mock('react-native', () => ({ Platform: h.platform, Vibration: { vibrate: h.vibrate } }));
vi.mock('expo-haptics', () => ({
  performAndroidHapticsAsync: h.perform,
  AndroidHaptics: {
    Segment_Tick: 'segment-tick',
    Clock_Tick: 'clock-tick',
    Context_Click: 'context-click',
    Confirm: 'confirm',
    Reject: 'reject',
    Long_Press: 'long-press',
  },
}));
vi.mock('@festie/shared/stores', () => ({ useUIStore: { getState: () => h.setting } }));

const read = (f: string) => readFileSync(join(__dirname, f), 'utf8');

describe('one buzz per action', () => {
  const after = (rank: number) => ({ rank, at: 1000 });

  it('skips a repeat or a weaker kind for 300 ms', () => {
    expect(skipHaptic(after(1), 'success', 1299)).toBe(true);
    expect(skipHaptic(after(1), 'selection', 1299)).toBe(true);
    expect(skipHaptic(after(1), 'success', 1300)).toBe(false);
    expect(skipHaptic(after(1), 'warning', 1001)).toBe(false);
  });

  it('never skips after a tick', () => {
    expect(skipHaptic(after(0), 'selection', 1001)).toBe(false);
    expect(skipHaptic(after(0), 'warning', 1001)).toBe(false);
  });

  it('leaves the SOS pattern alone for 800 ms, and never skips SOS', () => {
    expect(skipHaptic(after(3), 'error', 1799)).toBe(true);
    expect(skipHaptic(after(3), 'selection', 1799)).toBe(true);
    expect(skipHaptic(after(3), 'error', 1800)).toBe(false);
    expect(skipHaptic(after(3), 'heavy', 1001)).toBe(false);
  });
});

describe('Android playback', () => {
  let now = 0;
  beforeEach(() => {
    now += 10_000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    h.platform.Version = 34;
    h.setting.hapticsEnabled = true;
    h.vibrate.mockClear();
    h.perform.mockClear();
  });
  afterEach(() => vi.restoreAllMocks());

  it.each([
    [34, ['segment-tick', 'context-click', 'confirm', 'reject', 'reject']],
    [30, ['clock-tick', 'context-click', 'confirm', 'reject', 'reject']],
    [29, ['clock-tick', 'context-click', 'context-click', 'long-press', 'long-press']],
  ])('uses the system effects on API %i', (version, expected) => {
    h.platform.Version = version;
    for (const kind of ['selection', 'light', 'success', 'warning', 'error'] as const) {
      now += 1000;
      haptic(kind);
    }
    expect(h.perform.mock.calls.map((c) => c[0])).toEqual(expected);
    expect(h.vibrate).not.toHaveBeenCalled();
  });

  it('keeps the vibration pattern for SOS, even with haptics off', () => {
    h.setting.hapticsEnabled = false;
    haptic('heavy');
    expect(h.vibrate).toHaveBeenCalledWith([0, 200, 100, 200, 100, 200]);
    expect(h.perform).not.toHaveBeenCalled();
  });

  it('does not let a silenced kind block the next one', () => {
    h.setting.hapticsEnabled = false;
    haptic('success');
    h.setting.hapticsEnabled = true;
    haptic('success');
    haptic('success');
    expect(h.perform).toHaveBeenCalledTimes(1);
  });

  it('falls back to the vibration pattern when the effect is refused', async () => {
    h.perform.mockRejectedValueOnce(new Error('unsupported'));
    haptic('success');
    await vi.waitFor(() => expect(h.vibrate).toHaveBeenCalledWith([0, 30, 50, 30]));
  });

  it('drops a late fallback once SOS has started', async () => {
    h.perform.mockRejectedValueOnce(new Error('unsupported'));
    haptic('success');
    haptic('heavy');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(h.vibrate.mock.calls).toEqual([[[0, 200, 100, 200, 100, 200]]]);
  });
});

describe('haptic vocabulary (mobile)', () => {
  it('useHaptics uses the shared vocabulary and maps heavy and error on iOS', () => {
    const src = read('../hooks/useHaptics.ts');
    expect(src).toMatch(/import \{[^}]*VIBRATION_PATTERNS[^}]*\} from '@festie\/shared\/utils'/);
    expect(src).toMatch(/import \{[^}]*toAndroidPattern[^}]*\} from '@festie\/shared\/utils'/);
    expect(src).toMatch(/import \{[^}]*shouldBuzz[^}]*\} from '@festie\/shared\/utils'/);
    expect(src).toContain('ImpactFeedbackStyle.Heavy');
    expect(src).toContain('NotificationFeedbackType.Error');
  });

  it('CrewSos raises SOS with the heavy haptic only', () => {
    const src = read('CrewSos.tsx');
    expect(src).toContain('haptics.heavy()');
    expect(src).not.toContain('haptics.warning()');
  });
});
