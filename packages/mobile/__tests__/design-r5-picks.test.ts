import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (f: string) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

describe('design sweep r5: picks tab, picks image, controls (source-level guards)', () => {
  it('picks-image tells the truth about the preview, TBA picks and chips (R5-31, R5-32, R5-33)', () => {
    const src = read('app/picks-image.tsx');
    expect(src).toContain("canvas === 'lockscreen'\n              ? 'Preview only.");
    expect(src).toContain("'Tap it to see it full size.'");
    expect(src).toContain('no set time yet and');
    expect(src).toContain("' (nothing to show)'");
    expect(src).toContain("'At least one priority stays on.'");
    expect(src).toContain("announceForAccessibility('Showing stages')");
  });

  it('refresh error banner can be dismissed and is announced on iOS (R5-25)', () => {
    const src = read('app/(tabs)/picks.tsx');
    expect(src).toContain('error !== dismissedError');
    expect(src).toContain("Platform.OS === 'ios'");
    expect(src).toContain('setDismissedError(error)');
  });

  it('no "Unknown" stage, and reminder and note empty states name their list (R5-35, R5-36)', () => {
    const src = read('app/(tabs)/picks.tsx');
    expect(src).not.toContain("|| 'Unknown'");
    expect(src).toContain('title={`No matching ${activePlanList}`}');
    expect(read('components/PlanRows.tsx')).toContain("'TBA'");
  });

  it('controls row stacks for large text, keeps My day out of the radiogroup, search row is 44pt (R5-34)', () => {
    const row = read('components/picks/PicksControlsRow.tsx');
    expect(row).toContain('useLargeText');
    expect(row).toContain("(['day', 'priority'] as const).map(renderMode)");
    expect(read('components/picks/PicksSearchField.tsx')).toContain('inputRef.current?.focus()');
    expect(read('components/picks/styles.ts')).toMatch(/searchRow: \{[^}]*minHeight: 44/);
  });

  it('undo bar lasts longer with a screen reader on (R5-40)', () => {
    const src = read('components/ClashCards.tsx');
    expect(src).toContain('UNDO_BAR_SCREEN_READER_MS');
    expect(src).toContain("addEventListener('screenReaderChanged'");
  });
});
