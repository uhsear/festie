import { offsetAtSameHour } from './timelineDayOffset';

const PX_PER_MIN = 22 / 15;
const at = (minMin: number, gridOffset = 200) => ({ minMin, gridOffset });
/** The page offset that shows `min` at the top of the grid. */
const offsetOf = (min: number, day: { minMin: number; gridOffset: number }) =>
  day.gridOffset + (min - day.minMin) * PX_PER_MIN;

describe('offsetAtSameHour', () => {
  const friday = at(17 * 60);
  const saturday = at(12 * 60);

  it('keeps 20:00 at the top when the new day starts at a different hour', () => {
    const y = offsetOf(20 * 60, friday);
    expect(offsetAtSameHour(y, friday, saturday, PX_PER_MIN)).toBeCloseTo(offsetOf(20 * 60, saturday));
    expect(offsetAtSameHour(offsetOf(20 * 60, saturday), saturday, friday, PX_PER_MIN)).toBeCloseTo(y);
  });

  it('follows the grid when the rows above it change height', () => {
    const taller = at(12 * 60, 232);
    expect(offsetAtSameHour(offsetOf(20 * 60, friday), friday, taller, PX_PER_MIN)).toBeCloseTo(
      offsetOf(20 * 60, taller),
    );
  });

  it('stops at the top of the grid when the new day starts after the hour in view', () => {
    expect(offsetAtSameHour(offsetOf(13 * 60, saturday), saturday, friday, PX_PER_MIN)).toBe(200);
  });

  it('leaves the page alone while the controls are still in view', () => {
    expect(offsetAtSameHour(0, friday, saturday, PX_PER_MIN)).toBe(0);
    expect(offsetAtSameHour(200, friday, saturday, PX_PER_MIN)).toBe(200);
  });
});
