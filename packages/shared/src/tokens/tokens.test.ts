import { describe, expect, it } from 'vitest';
import { colors } from './colors';
import { colorsDaylight } from './colorsDaylight';
import { duration, durationEffects, durationSpatial, easing } from './motion';
import { radii } from './radii';
import { fontFamily, typeRoles } from './typography';

describe('the numbers of the common look', () => {
  it('has the corners 12, 20 and pill, beside the old names 4, 8 and 10', () => {
    // 8 stays for a check box and a skeleton line. xs and md have old users, which the design ratchet counts down.
    expect(radii).toEqual({ xs: 4, sm: 8, md: 10, default: 12, lg: 20, pill: 999 });
  });

  it('has three times: 160, 320 and 500 ms', () => {
    const { pulse, ...times } = duration;
    expect(pulse).toBe(750);
    expect(times).toEqual({ fast: 160, med: 160, slow: 320, flag: 500 });
    expect(durationEffects).toEqual({ fast: 160, med: 160, slow: 320 });
    expect(durationSpatial).toEqual({ fast: 320, med: 320, slow: 500 });
  });

  it('has one curve, except for the falling flag', () => {
    const { in: fall, ...curves } = easing;
    expect(easing.out.css).toBe('cubic-bezier(0.16, 1, 0.3, 1)');
    expect(fall).not.toEqual(easing.out);
    for (const [name, curve] of Object.entries(curves)) expect(curve, name).toEqual(easing.out);
    expect(easing.out.css).toBe(`cubic-bezier(${easing.out.bezier.join(', ')})`);
  });

  it('sets no role in capitals', () => {
    for (const [name, role] of Object.entries(typeRoles)) expect(role, name).not.toHaveProperty('transform');
    expect(typeRoles.micro.letterSpacing).toBe(0);
  });

  it('sets a sheet title at 20 and a card name at 18, both in the display face', () => {
    expect(typeRoles['display-sm']).toMatchObject({ family: fontFamily.display, size: 20, weight: 700 });
    expect(typeRoles['card-name']).toMatchObject({ family: fontFamily.display, size: 18, weight: 700 });
  });

  it('raises every surface on one solid ground', () => {
    expect([colors.bg.card, colorsDaylight.bg.card]).toEqual(['#1a1a1a', '#ffffff']);
    for (const p of [colors, colorsDaylight]) for (const c of [p.bg.card, p.bg.cardHover, p.bg.hover]) expect(c).toMatch(/^#/);
  });

  it('takes the chosen fill and ink from colours that exist', () => {
    expect(colors.bg.chosen).toBe(colors.aquaAlpha[15]);
    expect(colors.text.chosen).toBe(colors.accent.aqua);
    expect(colorsDaylight.text.chosen).toBe(colorsDaylight.text.primary);
  });
});
