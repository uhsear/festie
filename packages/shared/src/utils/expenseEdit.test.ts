import { describe, it, expect } from 'vitest';
import type { CrewExpense, UpdateCrewExpenseRequest } from '../types';
import { mergeExpenseEdit } from './expenseEdit';

const ids = ['a', 'b', 'c'];

const row = (over: Partial<CrewExpense> = {}): CrewExpense => ({
  id: 'e1',
  crew_id: 'crew-1',
  paid_by: 'a',
  paid_by_name: 'A',
  description: 'Diner',
  amount: '60.00',
  split_with: ['a', 'b'],
  split_amounts: null,
  category: 'food',
  planned: false,
  created_at: '2026-07-01T00:00:00Z',
  ...over,
});

/** What the form sends for `row()` when the user changes only `over`. */
const form = (over: Partial<UpdateCrewExpenseRequest> = {}): UpdateCrewExpenseRequest => ({
  description: 'Diner',
  amount: 60,
  splitWith: ['a', 'b'],
  category: 'food',
  planned: false,
  paidBy: 'a',
  ...over,
});

describe('mergeExpenseEdit', () => {
  it('keeps the $90 another member saved when the user corrects only the description', () => {
    expect(mergeExpenseEdit(ids, row(), row({ amount: '90.00' }), form({ description: 'Dinner' }))).toEqual({
      description: 'Dinner',
      amount: 90,
      splitWith: ['a', 'b'],
      category: 'food',
      planned: false,
    });
  });

  it('sends the values of the form when nobody else changed the row', () => {
    const request = form({ description: 'Dinner', amount: 75, category: 'other', planned: true, paidBy: 'b' });
    expect(mergeExpenseEdit(ids, row(), row(), request)).toEqual(request);
  });

  it('lets the last save win when both changed the amount', () => {
    expect(mergeExpenseEdit(ids, row(), row({ amount: '90.00' }), form({ amount: 75 })).amount).toBe(75);
  });

  it('returns the request unchanged when the row is gone', () => {
    const request = form({ description: 'Dinner' });
    expect(mergeExpenseEdit(ids, row(), undefined, request)).toBe(request);
  });

  it('takes the description, category and planned flag from the current row unless the user changed them', () => {
    const current = row({ description: 'Brunch', category: 'drinks', planned: true });
    expect(mergeExpenseEdit(ids, row({ description: 'Diner ' }), current, form({ amount: 75 }))).toEqual({
      description: 'Brunch',
      amount: 75,
      splitWith: ['a', 'b'],
      category: 'drinks',
      planned: true,
    });
    expect(
      mergeExpenseEdit(ids, row(), current, form({ description: 'Dinner', category: 'gas' })),
    ).toMatchObject({ description: 'Dinner', category: 'gas', planned: true });
    expect(mergeExpenseEdit(ids, row({ planned: true }), current, form({ planned: false })).planned).toBe(false);
  });

  it('sends a payer only when the user picked another one', () => {
    const moved = row({ paid_by: 'c' });
    expect(mergeExpenseEdit(ids, row(), moved, form())).not.toHaveProperty('paidBy');
    expect(mergeExpenseEdit(ids, row(), moved, form({ paidBy: undefined }))).not.toHaveProperty('paidBy');
    expect(mergeExpenseEdit(ids, row(), moved, form({ paidBy: 'b' })).paidBy).toBe('b');
  });

  describe('the amount, the people and the shares are one group', () => {
    const uneven = row({ amount: '90.00', split_with: ['a', 'b', 'c'], split_amounts: { a: 5000, b: 3000, c: 1000 } });
    const unevenShares = [
      { userId: 'a', cents: 5000 },
      { userId: 'b', cents: 3000 },
      { userId: 'c', cents: 1000 },
    ];

    it('takes all three from the current row when the user changed none', () => {
      expect(mergeExpenseEdit(ids, row(), uneven, form({ description: 'Dinner' }))).toMatchObject({
        amount: 90,
        splitWith: ['a', 'b', 'c'],
        shares: unevenShares,
      });
    });

    it('drops the old shares when the current row went back to an even split', () => {
      const request = form({ amount: 90, splitWith: ['a', 'b', 'c'], shares: unevenShares, category: 'gas' });
      const merged = mergeExpenseEdit(ids, uneven, row({ amount: '45.50' }), request);
      expect(merged).toMatchObject({ amount: 45.5, splitWith: ['a', 'b'], category: 'gas' });
      expect(merged).not.toHaveProperty('shares');
    });

    it.each<[string, Partial<UpdateCrewExpenseRequest>]>([
      ['the amount', { amount: 75 }],
      ['the people: one added', { splitWith: ['a', 'b', 'c'] }],
      ['the people: one taken out', { splitWith: ['a'] }],
      [
        'the shares: even to uneven',
        {
          shares: [
            { userId: 'a', cents: 4000 },
            { userId: 'b', cents: 2000 },
          ],
        },
      ],
    ])('takes all three from the form when the user changed %s', (_, change) => {
      const { amount, splitWith, shares } = mergeExpenseEdit(ids, row(), uneven, form(change));
      expect({ amount, splitWith, shares }).toEqual({
        amount: 60,
        splitWith: ['a', 'b'],
        shares: undefined,
        ...change,
      });
    });

    it.each<[string, UpdateCrewExpenseRequest['shares']]>([
      ['moved cents between people', [{ userId: 'a', cents: 4000 }, { userId: 'b', cents: 4000 }, { userId: 'c', cents: 1000 }]],
      ['went back to an even split', undefined],
    ])('takes all three from the form when the user %s', (_, shares) => {
      const request = form({ amount: 90, splitWith: ['a', 'b', 'c'], shares });
      const merged = mergeExpenseEdit(ids, uneven, row({ amount: '45.50' }), request);
      expect(merged).toMatchObject({ amount: 90, splitWith: ['a', 'b', 'c'] });
      expect(merged.shares).toEqual(shares);
    });
  });

  describe('people who left the crew', () => {
    it('does not count the leaver a plan form drops as a change by the user', () => {
      const opened = row({ planned: true, split_with: ['a', 'b', 'gone'] });
      const current = row({ planned: true, split_with: ['a', 'b', 'gone'], amount: '90.00' });
      expect(mergeExpenseEdit(ids, opened, current, form({ planned: true, description: 'Dinner' }))).toMatchObject({
        amount: 90,
        splitWith: ['a', 'b'],
      });
    });

    it('keeps a leaver in a real expense, and counts taking them out as a change', () => {
      const opened = row({ split_with: ['a', 'b', 'gone'] });
      const current = row({ split_with: ['a', 'b', 'gone'], amount: '90.00' });
      const untouched = form({ splitWith: ['a', 'b', 'gone'], description: 'Dinner' });
      expect(mergeExpenseEdit(ids, opened, current, untouched)).toMatchObject({
        amount: 90,
        splitWith: ['a', 'b', 'gone'],
      });
      expect(mergeExpenseEdit(ids, opened, current, form())).toMatchObject({ amount: 60, splitWith: ['a', 'b'] });
    });
  });
});
