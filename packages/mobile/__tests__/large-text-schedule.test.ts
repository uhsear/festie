// Source-level guards for T10 packet B (large text on the schedule screens).
import { read } from './read-source';


describe('T10 schedule large-text guards', () => {
  it('TimelineView caps the hint and widens the gutter at large text', () => {
    const src = read('components/TimelineView.tsx');
    expect(src).toMatch(/<Text style=\{styles\.hintText\} maxFontSizeMultiplier=/);
    expect(src).toContain('GUTTER_W_LARGE');
    expect(src).toContain('useLargeText()');
  });

  it('SegmentedControl caps the label scale instead of shrinking it', () => {
    const src = read('components/SegmentedControl.tsx');
    expect(src).toContain('SEGMENT_FONT_SCALE = 1.2');
    expect(src).not.toContain('adjustsFontSizeToFit');
  });

  it('SegmentedControl sizes slots to content and keeps the 44 target, so Timeline is not cut', () => {
    const src = read('components/SegmentedControl.tsx');
    const slot = src.match(/segmentSlot: \{([^}]*)\}/)![1]!;
    expect(slot).toContain('flexGrow: 1');
    expect(slot).toContain("flexBasis: 'auto'");
    expect(slot).not.toMatch(/flex: 1/);
    const segment = src.match(/\n {2}segment: \{([^}]*)\}/)![1]!;
    expect(segment).toContain('minWidth: 44');
    expect(segment).toContain('minHeight: 44');
    expect(src).toContain("typeStyle('label')");
    expect(src).not.toMatch(/letterSpacing|fontWeight/);
  });

  it('FestivalList caps the name and allows two location lines', () => {
    const src = read('components/FestivalList.tsx');
    expect(src).toContain("typeScaleCap('title')");
    expect(src).toMatch(/styles\.metaText\} numberOfLines=\{2\}/);
  });

  it('set sheet shrinks the photo, hides it at large text, and caps the name', () => {
    const src = read('app/set/[setId].tsx');
    expect(read('components/set-detail/styles.ts')).toContain('height: 64');
    expect(src).toContain("typeScaleCap('display-lg')");
    expect(src).toMatch(/artistPhoto && !largeText/);
  });

  it('SetCardMobile caps the artist title', () => {
    expect(read('components/SetCardMobile.tsx')).toContain("typeScaleCap('title')");

  });

  it('SetCardMobile caps the time at the same scale as the artist', () => {
    const line = read('components/SetCardMobile.tsx').split('\n').find((l) => l.includes('styles.time,'))!;
    expect(line).toContain("maxFontSizeMultiplier={typeScaleCap('title')}");
  });
});
