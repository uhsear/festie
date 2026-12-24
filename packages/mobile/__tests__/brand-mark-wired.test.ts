import { read } from './read-source';

// DP-72: both brand components draw the shared path data in token colours, with no PNG.
describe('brand components', () => {
  it('BrandMark draws the shared flag in the active theme accent, not a PNG', () => {
    const src = read('components/BrandMark.tsx');
    expect(src).toContain('<Path fill={colors.accent.aqua} d={festieMarkPath(SIZE)} />');
    expect(src).toContain('useTokens()');
    expect(src).not.toMatch(/require\(|<Image|splash-icon/);
  });

  it('BrandWordmark draws the shared name paths with the active theme palette', () => {
    const src = read('components/BrandWordmark.tsx');
    expect(src).toContain('festieNameArt(colors, largeText ? undefined : FESTIE_DISPLAY_NAME)');
    expect(src).toContain('<Path key={part.d} fill={part.fill} d={part.d} />');
    expect(src).not.toMatch(/require\(|<Image|splash-icon/);
  });

  // The flag is the F of the name, so a screen shows the name or the mark, never both.
  it.each(['app/(auth)/login.tsx', 'app/(auth)/register.tsx', 'app/(auth)/forgot-password.tsx', 'app/(auth)/complete-signup.tsx', 'app/reset-password.tsx'])(
    '%s shows the name without the mark',
    (file) => {
      const src = read(file);
      expect(src).toContain('<BrandWordmark');
      expect(src).not.toContain('BrandMark');
    },
  );
});
