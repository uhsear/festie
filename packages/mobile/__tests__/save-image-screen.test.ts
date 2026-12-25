import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Source-level guards: mobile tests run in plain node with no RN render harness.
const read = (...parts: string[]) => readFileSync(join(__dirname, '..', ...parts), 'utf8');
const src = read('app', 'picks-image.tsx');
const overlay = read('components', 'LockscreenOverlay.tsx');
const at = (part: string) => {
  const i = src.indexOf(part);
  expect(i, part).toBeGreaterThan(-1);
  return i;
};

describe('Save image screen', () => {
  it('puts the day and then what to include directly under the preview, before every other option', () => {
    const order = [
      '{previewBlock ?? <View />}',
      "heading('Day')",
      "heading('What to include')",
      // It comes and goes with the picture, so it must not move the choices.
      "chip('fit',",
      'Set it as your wallpaper',
      'accessibilityLabel="More options"',
      'styles.offscreen',
    ].map(at);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('keeps Save outside the scroll view, clear of the home bar', () => {
    const save = at('label={saveLabel}');
    const mainScrollEnd = src.indexOf('</ScrollView>', at('styles.offscreen'));
    expect(save).toBeGreaterThan(mainScrollEnd);
    expect(src.slice(mainScrollEnd, save)).toContain('paddingBottom: Math.max(t.spacing[3], insets.bottom)');
    expect(src.match(/label=\{saveLabel\}/g)).toHaveLength(1);
  });

  it('brings the wallpaper steps up after the first save, because they are below the choices', () => {
    expect(src).toMatch(/if \(!helpSeen\) \{\s+bringHelpUp\.current = true;\s+setShowHelp\(true\);/);
    expect(src).toContain('if (!bringHelpUp.current) return;');
  });

  it('draws the choices first and lays the picture out once per change, only when the options are known', () => {
    expect(src).toContain('useDeferredValue(hydrated ? draw : null, null)');
    expect(src).toContain('useMemo(() => drawNow?.() ?? null, [drawNow])');
    // The day chips and the empty state ask the cheap question, not the layout.
    expect(src).toContain('lockscreenHasSets(lockInput(i))');
    expect(src).not.toMatch(/lockFor\([^)]*\)\.empty/);
  });

  it('shows the day of the picture over the preview, never a fixed date', () => {
    expect(src).toContain('date={dayDate(page.dayIndex)}');
    expect(overlay).toContain('{date}');
    expect(overlay).not.toMatch(/(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day \d/);
  });

  it('puts the display name on Story and Print only, never the login name', () => {
    expect(src).toContain('useAuthStore((s) => s.user?.name)');
    expect(src).not.toMatch(/user\?*\.username/);
    const lockInput = src.slice(at('const lockInput = useCallback('), at('const lockFor = useCallback('));
    expect(lockInput).not.toContain('owner');
  });

  it('has one look, and offers the size without the clock gap for the grids only', () => {
    expect(src).not.toMatch(/lockStyle|'Flag'|'Plain'/);
    expect(src).toContain("const canvas: LockscreenCanvas = needsPicks ? 'lockscreen' : gridCanvas;");
    expect(src).toMatch(/\{needsPicks\s+\? null\s+: switchRow\('Leave room for the clock'/);
  });

  it('shows Story and Print larger than the lock screen, and opens them at full size too', () => {
    expect(src).toContain('(largeText ? 0.34 : lockscreen ? 0.42 : 0.58)');
    const story = src.slice(at(') : story ? ('), at('accessibilityLabel="Making the preview"'));
    expect(story).toContain('onPress={() => setFullSize(true)}');
    expect(story).toContain('{expandButton}');
    const modal = src.slice(at('{fullSize && (lockModel || story) ? ('));
    expect(modal).toContain('<ScheduleImagePoster model={story} pointScale={width / story.width} />');
  });

  it('leaves the picks without a time out of the line under the lock screen, so the line stays short', () => {
    expect(src.slice(at('const statusLine = '), at('const timesAsOf'))).not.toContain('untimedText');
    expect(src).toContain('{!lockscreen && ready && untimedText ? (');
  });

  it('says the hours of an image only when there are several', () => {
    expect(src).toContain('pageCount > 1 ? [`Image ${visiblePage + 1} of ${pageCount}`, pageSpan(visiblePage)] : []');
  });
});
