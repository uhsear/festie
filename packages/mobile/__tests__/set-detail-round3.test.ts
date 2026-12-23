import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
// @ts-expect-error -- @types/react-dom is not a mobile dependency; the call below is typed by usage
import { renderToStaticMarkup } from 'react-dom/server';
import { isRepeatPress, usePickPop } from '../hooks/usePickPop';

const motion = vi.hoisted(() => ({ reduce: false, shared: [] as { value: unknown }[] }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' }, Pressable: () => null }));
vi.mock('react-native-reanimated', () => ({
  default: { createAnimatedComponent: (component: unknown) => component },
  Easing: { bezier: () => null },
  interpolateColor: () => '',
  useAnimatedStyle: () => ({}),
  useSharedValue: (value: unknown) => {
    const shared = { value, set: (next: unknown) => void (shared.value = next) };
    motion.shared.push(shared);
    return shared;
  },
  withSequence: (...steps: unknown[]) => steps,
  withSpring: (to: number) => `spring ${to}`,
  withTiming: (to: number, config: { duration: number }) => `${to} in ${config.duration}`,
}));
vi.mock('../hooks/useTokens', () => ({ useTokens: () => ({ colors: { overlay: {}, border: {} } }) }));
vi.mock('../hooks/useReduceMotion', () => ({ useReduceMotion: () => motion.reduce }));
vi.mock('../lib/priorityColor', () => ({ priorityColor: () => '' }));

// Source-level guards: mobile tests run in plain node with no RN render harness.
const screen = readFileSync(join(__dirname, '..', 'app/set/[setId].tsx'), 'utf8');

/** Mounts a Must button, presses it on or off, and returns its fill and scale values. */
function pressPick(turnsOn: boolean) {
  motion.shared = [];
  let play: (on: boolean) => void = () => {};
  const Probe = () => {
    ({ play } = usePickPop('must', !turnsOn));
    return null;
  };
  renderToStaticMarkup(createElement(Probe));
  play(turnsOn);
  return motion.shared.map((shared) => shared.value);
}

describe('mobile set detail sheet, design sweep round 3', () => {
  it('goes read-only on an archived festival', () => {
    expect(screen).toContain('useFestivalReadOnly()');
    // One guard for the pick, one for the reminder.
    expect(screen.split('if (!set || !currentFestival || readOnly) return;')).toHaveLength(3);
    expect(screen).toContain('disabled={readOnly}');
  });

  it('offers Remove pick, and never locks the pick buttons on the network', () => {
    expect(screen).toContain('label="Remove pick"');
    expect(screen).toMatch(/if \(isRepeat\(value\)\) return;\s*play\(!active\);/);
    expect(screen).not.toMatch(/priorityBusy|<SheetPickButton[^>]*disabled/);
  });

  // The second press of a double tap would remove the pick that the first one made.
  it('ignores a second press on the same option for 400 ms, and never one on another option', () => {
    const last = { value: 'must', at: 1000 } as const;
    expect(isRepeatPress(null, 'must', 1000)).toBe(false);
    expect(isRepeatPress(last, 'must', 1399)).toBe(true);
    expect(isRepeatPress(last, 'must', 1400)).toBe(false);
    expect(isRepeatPress(last, 'want-to-see', 1001)).toBe(false);
  });

  it('fills and pops in the press itself, pops only for a pick, and stays still under reduced motion', () => {
    motion.reduce = false;
    expect(pressPick(true)).toEqual(['1 in 120', ['1.08 in 120', 'spring 1']]);
    expect(pressPick(false)).toEqual(['0 in 120', 1]);
    motion.reduce = true;
    expect(pressPick(true)).toEqual([1, 1]);
  });

  it('keeps an active must pick as a coral outline, not a fill', () => {
    const pop = readFileSync(join(__dirname, '..', 'hooks/usePickPop.ts'), 'utf8');
    expect(pop).toContain("const outline = value === 'must';");
    expect(pop).toMatch(/backgroundColor: interpolateColor\([^\n]*outline \? t\.colors\.overlay\[3\] : accent\]/);
    expect(screen).toContain('active ? (isMust ? accent : t.colors.text.onLightAccent)');
  });

  it('uses the shared status label, share text, who-going title and stage fallback', () => {
    expect(screen).toContain('label={badgeStatus.label}');
    expect(screen).not.toContain("'Live now'");
    expect(screen).toContain('setShareText(');
    expect(screen).toContain('whoGoingTitle(');
    expect(screen).toContain('setDetailStageName(');
    expect(screen).not.toContain("|| 'Unknown'");
  });

  it('puts the share link in the message on Android only', () => {
    expect(screen).toContain("Platform.OS === 'ios'");
    expect(screen).toContain('nativeSharePayload(text, shareUrl');
  });

  it('toasts when a link cannot open', () => {
    expect(screen).toContain("Couldn't open that link.");
  });

  it('uses AppPressable for the reminder panel, chips and status actions', () => {
    expect(screen).not.toMatch(/<TouchableOpacity\s+style=\{(styles\.panelButton|styles\.statusAction|\[\s*styles\.reminderChip)/);
    expect(screen).toContain("canRemind ? 'notifications-outline' : 'create-outline'");
  });

  it('imports only declared deps and shared subpaths', () => {
    expect(screen).not.toMatch(/from '(zustand|zod|socket\.io-client)/);
  });
});
