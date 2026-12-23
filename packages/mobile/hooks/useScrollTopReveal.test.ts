import { describe, expect, it } from 'vitest';
import { nextScrollTopReveal, type ScrollTopReveal } from './useScrollTopReveal';

const VIEWPORT = 600;
const CONTENT = 6000;
const END = CONTENT - VIEWPORT;

/** Feeds a run of offsets through the rule and returns whether the button shows after each one. */
function run(offsets: number[], start: ScrollTopReveal = { y: 0, turn: 0, shown: false }, content = CONTENT) {
  let state = start;
  return offsets.map((y) => {
    state = nextScrollTopReveal(state, {
      contentOffset: { x: 0, y },
      contentSize: { width: 390, height: content },
      layoutMeasurement: { width: 390, height: VIEWPORT },
    });
    return state.shown;
  });
}

describe('nextScrollTopReveal', () => {
  it('stays hidden while reading down, however far', () => {
    expect(run([700, 1500, 4000])).toEqual([false, false, false]);
  });

  it('shows after more than 24 pt up, added over several events', () => {
    expect(run([3000, 2990, 2976, 2975])).toEqual([false, false, false, true]);
  });

  it('hides on any downward scroll and needs a new 24 pt up', () => {
    expect(run([3000, 2900, 2901, 2880, 2876])).toEqual([false, true, false, false, true]);
  });

  it('hides within two viewports of the top', () => {
    expect(run([1300, 1201, 1200, 0])).toEqual([false, true, false, false]);
  });

  it('ignores the bounce at the end and at the top', () => {
    // Back from 60 pt past the end is the spring, not the person.
    expect(run([END, END + 60, END + 30, END])).toEqual([false, false, false, false]);
    expect(run([0, -80, -20, 0])).toEqual([false, false, false, false]);
  });

  it('hides at the top of a list that became shorter than the screen', () => {
    expect(run([0], { y: 3000, turn: 3100, shown: true }, 300)).toEqual([false]);
  });

  it('stays hidden during the scroll to the top after a tap, whose turn is set to 0', () => {
    expect(run([2500, 1500, 0], { y: 3000, turn: 0, shown: false })).toEqual([false, false, false]);
  });
});
