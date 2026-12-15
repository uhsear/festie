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
});
