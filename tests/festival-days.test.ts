import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { dayPositions, inDateOrder } from '../lib/festival-days';

const day = (label: string, date: string, ...ids: string[]) => ({ label, date, sets: ids.map((id) => ({ id })) });
const moves = (before: any[], after: any[]) => Object.fromEntries(dayPositions(before, after));

describe('inDateOrder', () => {
  test('sorts the dated days and leaves an undated day in its place', () => {
    const days = [day('Sat', '2026-06-06'), day('Camping', ''), day('Fri', '2026-06-05')];
    assert.deepEqual(inDateOrder(days).map((d) => d.label), ['Fri', 'Camping', 'Sat']);
  });
  test('keeps the array, and the order of two days with one date, when nothing moves', () => {
    const days = [day('Day', '2026-06-05'), day('Night', '2026-06-05'), day('Sat', '2026-06-06')];
    assert.equal(inDateOrder(days), days);
  });
});

describe('dayPositions', () => {
  const [d1, d2] = [day('Day 1', '2026-06-05', 'a', 'b'), day('Day 2', '2026-06-06', 'c')];

  test('an earlier day moves the others on, also when they are named anew', () => {
    assert.deepEqual(moves([d1, d2], [day('Day 0', '2026-06-04'), d1, d2]), { 0: 1, 1: 2 });
    const [e1, e2] = [day('Day 1', '2026-06-05'), day('Day 2', '2026-06-06')];
    const renamed = [day('Day 1', '2026-06-04'), day('Day 2', '2026-06-05'), day('Day 3', '2026-06-06')];
    assert.deepEqual(moves([e1, e2], renamed), { 0: 1, 1: 2 });
  });
  test('a festival that moves by one day keeps its days, with and without sets', () => {
    assert.deepEqual(moves([d1, d2], [{ ...d1, date: '2026-06-06' }, { ...d2, date: '2026-06-07' }]), { 0: 0, 1: 1 });
    const bare = [day('Day 1', '2026-06-05'), day('Day 2', '2026-06-06')];
    assert.deepEqual(moves(bare, [day('Day 1', '2026-06-06'), day('Day 2', '2026-06-07')]), { 0: 0, 1: 1 });
  });
  test('a day that gives its sets to another day is still itself', () => {
    assert.deepEqual(moves([d1, d2], [day('Day 1', '2026-06-05', 'c'), day('Day 2', '2026-06-06', 'a', 'b')]), { 0: 0, 1: 1 });
  });
  test('a removed day has no place, and a day that replaces it does not inherit', () => {
    assert.deepEqual(moves([d1, d2], [d2]), { 1: 0 });
    assert.deepEqual(moves([d1, d2], [day('Thursday', '2026-06-04'), d2]), { 1: 1 });
  });
  test('a day without a date and a name goes by its position', () => {
    assert.deepEqual(moves([day('', '')], [day('Friday', '2026-06-05')]), { 0: 0 });
  });
});
