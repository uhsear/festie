import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (f: string) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

describe('design sweep r4: picks clash cards, plan rows, save image (source-level guards)', () => {
  it('clash rows name the priority, time range and stage, with an icon not a colour dot', () => {
    const src = read('components/ClashCards.tsx');
    expect(src).toContain('PRIORITY_SYMBOLS[pick.priority].short');
    expect(src).toContain('<PriorityIcon priority={pick.priority}');
    expect(src).toContain('getStageName(pick.set.stageId)');
    expect(src).not.toContain('clashPriorityDot');
  });

  it('archived shows no clash cards', () => {
    const src = read('components/ClashCards.tsx');
    expect(src).toContain('const readOnly = useFestivalReadOnly();');
    expect(src).toContain('if (readOnly || (groups.length === 0 && !bar)) return null;');
    expect(src).not.toContain('busy={busy || readOnly}');
  });

  it('plan rows speak the priority and show its icon', () => {
    const src = read('components/PlanRows.tsx');
    expect(src).toContain('PRIORITY_SYMBOLS[item.priority].short');
    expect(src).toContain('<PriorityIcon priority={item.priority}');
  });

  it('save image: Light name, empty-day cue, shape control first, page sync and token colours', () => {
    const src = read('app/picks-image.tsx');
    expect(src).toContain("label: 'Light'");
    expect(src).not.toContain('Sunlight');
    expect(src).toContain("' (no picks)'");
    expect(src).not.toContain('Back to lock screen');
    const shapeControl = src.indexOf('<SegmentedControl options={SHAPE_OPTIONS}');
    expect(shapeControl).toBeGreaterThan(-1);
    expect(shapeControl).toBeLessThan(src.indexOf('{previewBlock ?? <View />}'));
    expect(src).toContain('stickyHeaderIndices={previewBlock ? [2] : undefined}');
    expect(src).toContain('onMomentumScrollEnd');
    expect(src).toContain('accessibilityLiveRegion="polite"');
    expect(src).not.toMatch(/'#(?:000|fff)'|rgba\(/);
  });
});
