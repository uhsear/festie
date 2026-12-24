import { describe, expect, it } from 'vitest';
import { isSheetDrag, releaseClosesSheet, sheetBottomInset, sheetDragOffset } from './sheetLayout';

describe('isSheetDrag', () => {
  it('claims a downward pull past the slop', () => {
    expect(isSheetDrag(0, 7)).toBe(true);
    expect(isSheetDrag(-6, 7)).toBe(true);
  });
  it('leaves a tap, a sideways move and an upward move alone', () => {
    expect(isSheetDrag(0, 6)).toBe(false);
    expect(isSheetDrag(20, 10)).toBe(false);
    expect(isSheetDrag(-20, 10)).toBe(false);
    expect(isSheetDrag(0, -40)).toBe(false);
  });
});

describe('releaseClosesSheet', () => {
  it('closes past 80 pt or on a fast flick down', () => {
    expect(releaseClosesSheet(81, 0)).toBe(true);
    expect(releaseClosesSheet(20, 0.6)).toBe(true);
  });
  it('returns after a short slow pull or a release above the start', () => {
    expect(releaseClosesSheet(80, 0)).toBe(false);
    expect(releaseClosesSheet(20, 0.5)).toBe(false);
    expect(releaseClosesSheet(-5, 0.6)).toBe(false);
  });
});

describe('sheetDragOffset', () => {
  it('sticks to the finger going down and gives a fifth of the way going up', () => {
    expect(sheetDragOffset(120)).toBe(120);
    expect(sheetDragOffset(0)).toBe(0);
    expect(sheetDragOffset(-100)).toBe(-20);
  });
});

describe('sheetBottomInset', () => {
  it('drops the tab bar that a native tab adds to the home indicator', () => {
    expect(sheetBottomInset(83, 34)).toBe(34);
  });
  it('keeps the measured inset when it is smaller or the window metrics are missing', () => {
    expect(sheetBottomInset(34, 34)).toBe(34);
    expect(sheetBottomInset(0, 34)).toBe(0);
    expect(sheetBottomInset(24, undefined)).toBe(24);
  });
});
