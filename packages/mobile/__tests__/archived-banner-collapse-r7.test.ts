// Decision R2-212: the archived banner shows its title only; a tap opens the detail.
import { read } from './read-source';

describe('ArchivedBanner collapse', () => {
  const src = read('components/ArchivedBanner.tsx');

  it('starts collapsed and toggles on press', () => {
    expect(src).toContain('useState(false)');
    expect(src).toContain('setOpen((v) => !v)');
    expect(src).toContain('{open ? <Text style={s.detail}');
  });

  it('is a button that reports expanded and has a 44pt target', () => {
    expect(src).toContain('accessibilityRole="button"');
    expect(src).toContain('accessibilityState={{ expanded: open }}');
    expect(src).toContain('minHeight: 44');
  });

  it('keeps the existing copy and does not put the detail in the collapsed label', () => {
    expect(src).toContain('ARCHIVE_COPY.bannerDetail');
    expect(src).toContain('const label = ARCHIVE_COPY.banner;');
  });

  it('links the Wrap from the opened detail, for a signed-in person, at a 44pt target', () => {
    expect(src).toMatch(
      /\{open && signedIn \? \(\s*<AppPressable style=\{s\.wrapLink\} onPress=\{\(\) => leaveSheet\(\(\) => router\.push\('\/wrap'\)\)\} accessibilityRole="button">\s*<Text [^>]*>\{COPY\.wrap\.openNeutral\}/,
    );
    expect(src).toMatch(/wrapLink: \{[^}]*minHeight: 44/);
  });

  it('is one caption line without an icon or padding, and overlaps the status bar only when it is the top bar', () => {
    expect(src).not.toContain('archive-outline');
    expect(src.match(/<Ionicons/g)).toHaveLength(1);
    expect(src).toMatch(/title: \{[^}]*typeStyle\('caption', 600\)/);
    expect(src).toContain('{ paddingTop: padTop ? insets.top : 0 }');
    const banner = src.match(/\n {2}banner: \{([^}]*)\}/)![1]!;
    expect(banner).not.toMatch(/padding(Top|Bottom|Vertical)/);
    expect(src.match(/marginTop/g)).toHaveLength(1);
    expect(src).toContain('padTop && { marginTop: -Math.min(insets.top, t.spacing[3]) }');
  });

  it('stays on every tab, hides on the Wrap and while the festival picker is open, and says so to the chrome', () => {
    // A bar that differs between tabs moves the page title on every switch.
    for (const path of ['/account', '/settings', '/privacy']) expect(src).not.toContain(path);
    expect(src).toContain("const onWrap = usePathname() === '/wrap';");
    expect(src).toContain('const pickerOpen = useFestivalPickerOpen();');
    expect(src).toContain('const visible = readOnly && !onWrap && !pickerOpen;');
    expect(src).toContain('onActiveChange?.(visible);');
    expect(src).toContain('if (!visible) return null;');
  });

  it('announces the switch to archived only, not each return from the picker', () => {
    expect(src).toContain("if (readOnly && Platform.OS === 'ios')");
    expect(src).toContain('[readOnly, label]');
  });

  it('the festival list marks the picker open while its screen has focus', () => {
    const list = read('components/FestivalList.tsx');
    expect(list).toMatch(/useFocusEffect\(\s*useCallback\(\(\) => \{\s*setPickerOpen\(true\);\s*return \(\) => setPickerOpen\(false\);/);
  });
});
