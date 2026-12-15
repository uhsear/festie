import { describe, it, expect } from 'vitest';
import { read } from './read-source';

describe('Now & Next live card parity and large text', () => {
  const src = read('components/NowSurface.tsx');
  it('shows the priority on live cards and names it in the accessibility label', () => {
    expect(src).toContain('shownLive.map(({ set, end, priority })');
    expect(src).toContain('testID="fm-live-priority"');
    expect(src).toContain("${priority ? `, ${PRIORITY_SYMBOLS[priority].label}` : ''}");
  });
  it('turns the ending-soon live countdown danger red, keeping amber for the upcoming countdown', () => {
    expect(src).toContain('countdownEndingSoon: { color: t.colors.text.danger }');
    expect(src).toContain('endingSoon && s.countdownEndingSoon');
    expect(src).toContain('(imminent || walk?.late) && s.countdownImminent');
  });
  it('drops the fixed time column and the one-line crew limits at large text', () => {
    expect(src).toContain('largeText ? s.timeColLarge : s.timeCol');
    expect(src).toContain('numberOfLines={largeText ? undefined : 1}');
    expect(src).toContain('{largeText ? <Freshness row={row} /> : null}');
  });
});
