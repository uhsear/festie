import { read } from './read-source';

// DP-72: both brand components draw the shared Trail F path data in token colours, with no PNG.
describe('brand components', () => {
  it('BrandMark draws festieMarkParts with the active theme palette, not a PNG', () => {
    const src = read('components/BrandMark.tsx');
    expect(src).toContain('festieMarkParts(colors, SIZE)');
    expect(src).toContain('useTokens()');
    expect(src).not.toMatch(/require\(|<Image|splash-icon/);
  });

  it('BrandWordmark draws the shared wordmark path in text.primary', () => {
    const src = read('components/BrandWordmark.tsx');
    expect(src).toContain('d={FESTIE_WORDMARK_PATH}');
    expect(src).toContain('fill={colors.text.primary}');
  });
});
