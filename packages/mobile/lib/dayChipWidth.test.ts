import { dayChipWidth } from './dayChipWidth';

describe('dayChipWidth', () => {
  it('takes the floored share when it clears the content, so 10 chips fit an 800 dp row', () => {
    // Verifier case: share about 66.4 dp, content plus padding about 65 dp.
    const w = dayChipWidth(40.6, 66.4, 12);
    expect(w).toBe(66);
    expect(10 * w).toBeLessThanOrEqual(10 * 66.4);
  });

  it('uses the content width plus slack when the share is too narrow, so the row scrolls', () => {
    expect(dayChipWidth(40.6, 50, 12)).toBe(67);
  });

  it('keeps the slack when the share only equals the content width', () => {
    expect(dayChipWidth(41, 65.9, 12)).toBe(67);
  });
});
