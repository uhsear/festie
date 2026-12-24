// Source-level guards for T10 packet F (intro and auth screens at large text).
import { read } from './read-source';


describe('T10 large text: intro and auth (source-level guards)', () => {
  it.each(['login', 'register', 'forgot-password'])('%s caps the wordmark and subtitle', (name) => {
    const src = read(`app/(auth)/${name}.tsx`);
    expect(src).toContain('<BrandWordmark');
    expect(src).toContain('maxFontSizeMultiplier={MAX_FONT_SCALE}');
  });

  it('BrandWordmark is a fixed-size drawing that names itself as a header', () => {
    const src = read('components/BrandWordmark.tsx');
    expect(src).toContain('accessibilityLabel={AUTH_COPY.wordmark}');
    expect(src).toContain('accessibilityRole="header"');
  });

  it('BrandWordmark still shows at large text, as the smaller one-line name', () => {
    const src = read('components/BrandWordmark.tsx');
    expect(src).toContain('festieNameArt(colors, largeText ? undefined : FESTIE_DISPLAY_NAME)');
    expect(src).toContain('largeText ? ONE_LINE_HEIGHT : DISPLAY_HEIGHT');
    expect(src).not.toContain('return null');
  });

  it('BrandMark hides at large text', () => {
    const src = read('components/BrandMark.tsx');
    expect(src).toContain('useLargeText()');
    expect(src).toContain('return null');
  });

  it('FirstRunIntro drops the hero at large text and caps Skip', () => {
    const src = read('components/FirstRunIntro.tsx');
    expect(src).toContain('useLargeText()');
    expect(src).toContain('{!largeText && (');
    expect(src).toContain('<Text style={styles.skip} maxFontSizeMultiplier={MAX_FONT_SCALE}>');
  });
});
