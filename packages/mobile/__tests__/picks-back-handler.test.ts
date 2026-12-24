import { describe, it, expect } from 'vitest';
import { read } from './read-source';

// Source-level guard: mobile tests run in plain node with no RN render harness.
describe('picks hardware Back', () => {
  it('closes search, bulk bar, plan list then My day, else falls through', () => {
    const src = read('app/(tabs)/picks.tsx');
    const block = src.slice(src.indexOf("addEventListener('hardwareBackPress'"));
    const order = ['if (searchOpen)', 'if (bulkOpen)', 'if (activePlanList)', 'if (myDayMode)', 'return false;'].map((m) => block.indexOf(m));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(src).toContain('useFocusEffect(');
  });

  it('leaves the tab when the plan list opened by itself, because nothing is behind it', () => {
    expect(read('app/(tabs)/picks.tsx')).toMatch(
      /if \(!planListPinned\) setPlanList\(null\);\s+return !planListPinned;/,
    );
  });
});
