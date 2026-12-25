import { describe, it, expect } from 'vitest';
import { read } from './read-source';

describe('Button ink order: primary, secondary, ghost, disabled', () => {
  const src = read('components/Button.tsx');
  const labelColor = (name: string) => src.match(new RegExp(`${name}: \\{\\s*color: t\\.colors\\.([\\w.]+)`))?.[1];
  const iconColor = (variant: string) => src.match(new RegExp(`${variant}: \\(t\\) => t\\.colors\\.([\\w.]+),`))?.[1];

  // A grey secondary label reads as disabled: text.disabled is brighter than text.secondary on Stage.
  it('secondary label and icon use primary ink', () => {
    expect(labelColor('labelSecondary')).toBe('text.primary');
    expect(iconColor('secondary')).toBe('text.primary');
  });

  it('quiet and its old name ghost use primary ink on the quiet ground', () => {
    expect(labelColor('labelGhost')).toBe('text.primary');
    expect(iconColor('ghost')).toBe('text.primary');
    expect(iconColor('quiet')).toBe('text.primary');
  });

  it('a disabled button of any variant uses disabled ink', () => {
    expect(labelColor('labelDisabled')).toBe('text.disabled');
    expect(src).toContain('isDisabled ? t.colors.text.disabled : ICON_COLOR[variant](t)');
    expect(src.indexOf('isDisabled && styles.labelDisabled')).toBeGreaterThan(src.indexOf('VARIANT_TEXT[variant](styles),'));
  });
});
