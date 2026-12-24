// Source-level guards for the design-sweep r3 mobile a11y fixes.
import { read } from './read-source';

describe('design sweep r3: mobile a11y misc', () => {
  it('Button reports busy and cannot lose it to caller props', () => {
    const src = read('components/Button.tsx');
    expect(src).toContain('accessibilityState={{ ...rest.accessibilityState, disabled, busy: loading }}');
    expect(src).toContain('loading ? (loadingLabel ?? label)');
    expect(src.indexOf('{...rest}')).toBeLessThan(src.indexOf('accessibilityState='));
  });

  it('Vibration row sits outside the Appearance radiogroup, in its own card', () => {
    const src = read('app/settings/[section].tsx');
    const group = src.indexOf('accessibilityRole="radiogroup"');
    expect(group).toBeGreaterThan(-1);
    expect(src.indexOf('testID="haptics-switch"')).toBeGreaterThan(group);
    expect(src.slice(group)).toMatch(/\}\)\}\s*<\/View>\s*<\/View>\s*<View style=\{styles\.card\}>\s*<View style=\{\[styles\.row, large && styles\.rowStacked\]\}>\s*<RowIcon name="phone-portrait-outline"[^>]*\/>/);
  });

  it('join screen has an accessible title', () => {
    expect(read('app/join/[code].tsx')).toContain("headerShown: false, title: 'Crew invite'");
  });
});
