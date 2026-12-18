import { describe, expect, it } from 'vitest';
import { read } from './read-source';

// Real tap targets need press feedback (ripple on Android, opacity on iOS) from AppPressable.
// Backdrops and focus wrappers (the Dob picker overlay and card) stay bare on purpose.
describe('press feedback on remaining tap targets', () => {
  it.each([
    'components/TBASection.tsx',
    'components/FestivalChoiceSheet.tsx',
    'components/HandOverSheet.tsx',
    'app/admin/audit.tsx',
  ])('%s has no bare Pressable', (file) => {
    const src = read(file);
    expect(src).toContain("import AppPressable from");
    expect(src).not.toMatch(/<Pressable\b/);
  });

  it.each([
    ['components/TBASection.tsx', 'accessibilityRole="button"'],
    ['components/FestivalChoiceSheet.tsx', 'accessibilityLabel={o.label}'],
    ['components/HandOverSheet.tsx', 'accessibilityRole="radio"'],
    ['app/admin/audit.tsx', 'accessibilityState={{ expanded: isExpanded }}'],
  ])('%s keeps its accessibility props', (file, prop) => {
    expect(read(file)).toContain(prop);
  });
});
