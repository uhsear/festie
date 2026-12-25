// Decision R3gaps-87: the banner stack pushes the navigator down instead of covering native headers.
import { read } from './read-source';

describe('banners push the navigator down', () => {
  const layout = read('app/_layout.tsx');
  const topBanners = layout.slice(layout.indexOf('topBanners: {'), layout.indexOf('function RootLayout'));

  it('is not an absolute overlay any more', () => {
    expect(topBanners).not.toContain("position: 'absolute'");
    expect(layout).not.toContain('styles.topOverlay');
  });

  it('keeps the scroll cap and does not grow past its bars', () => {
    expect(topBanners).toContain("maxHeight: '40%'");
    expect(topBanners).toContain('flexGrow: 0');
  });

  it('renders every banner before the Stack container', () => {
    const stack = layout.indexOf('<Stack\n');
    for (const banner of ['<OfflineBanner', '<SosBanner', '<AnnouncementBanner', '<VerifyEmailBanner', '<ArchivedBanner']) {
      expect(layout.indexOf(banner)).toBeGreaterThan(-1);
      expect(layout.indexOf(banner)).toBeLessThan(stack);
    }
  });

  it('wraps the Stack in a zero-top inset while a banner shows, so no header pads twice', () => {
    expect(layout).toContain('SafeAreaInsetsContext');
    // header-top-inset.test.ts checks what insetsUnderBars returns on each platform.
    expect(layout).toContain('const navigatorInsets = useMemo(() => insetsUnderBars(insets, barShows), [insets, barShows]);');
    for (const [open, close] of [
      ['<SafeAreaInsetsContext.Provider value={navigatorInsets}>', '</SafeAreaInsetsContext.Provider>'],
      ['<HeaderTopInsetProvider value={navigatorInsets.top}>', '</HeaderTopInsetProvider>'],
    ]) {
      expect(layout).toContain(open);
      expect(layout.indexOf(open!)).toBeLessThan(layout.indexOf('<Stack\n'));
      expect(layout.indexOf(close!)).toBeGreaterThan(layout.indexOf('</Stack>'));
    }
  });

  it('takes the inset from what the banners report, not from a height measured after they were drawn', () => {
    expect(layout).toContain('const barShows = bannerActive || sosActive || announcementActive || verifyActive || archivedActive;');
    expect(layout).toMatch(/<ArchivedBanner\s[^>]*onActiveChange=\{setArchivedActive\}/);
    expect(layout).not.toMatch(/topBannerHeight/i);
  });

  it('lets the ended-festival bar wait while two other bars show', () => {
    expect(layout).toMatch(
      /<ArchivedBanner\s[^>]*hidden=\{\[bannerActive, sosActive, announcementActive, verifyActive\]\.filter\(Boolean\)\.length >= 2\}/,
    );
    // Mounted without a condition: archived-banner-return.test.ts checks what the hidden state keeps.
    expect(layout).not.toMatch(/&& \(\s*<ArchivedBanner/);
  });

  it.each(['OfflineBanner', 'SosBanner', 'AnnouncementBanner', 'VerifyEmailBanner', 'ArchivedBanner'])(
    '%s reports before the frame is drawn',
    (banner) => {
      expect(read(`components/${banner}.tsx`)).toMatch(/useLayoutEffect\(\(\) => \{\s*onActiveChange\?\.\(\w+\);\s*return \(\) => onActiveChange\?\.\(false\);/);
    },
  );

  it('on Android keeps the real inset and hides the header padding under the banner', () => {
    // Android native headers pad by the window inset, so a zero context inset leaves an empty strip.
    expect(layout).toContain('IS_ANDROID && barShows && { marginTop: -insets.top }');
    expect(layout).toMatch(/navigator: \{[^}]*zIndex: -1/);
  });
});
