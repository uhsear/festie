import { describe, it, expect } from 'vitest';
import { indexCrewDays } from './crewDays';
import {
  canSplitByDays,
  checkSplit,
  formerPayerLabel,
  formerSplitMembers,
  isDefaultSplit,
  isSoloExpense,
  isSplitOpen,
  splitByDays,
  splitDraft,
  splitEvenly,
  startUneven,
  storedPayer,
  toggleSplitMember,
} from './expenseSplitDraft';

const ids = ['a', 'b', 'c'];
// b attends 1 of 3 days, c attends none, a has not answered (counts as all 3).
const days = indexCrewDays([
  { userId: 'b', dayIndex: 0, answer: 'no' },
  { userId: 'b', dayIndex: 1, answer: 'no' },
  { userId: 'c', dayIndex: 0, answer: 'no' },
  { userId: 'c', dayIndex: 1, answer: 'no' },
  { userId: 'c', dayIndex: 2, answer: 'no' },
]);

describe('splitDraft', () => {
  it('starts a new expense as an even split over everyone', () => {
    expect(splitDraft(ids)).toEqual({ splitWith: ids, uneven: false, shareText: {}, removed: [] });
  });

  it('loads a row: keeps former members and prefills the stored shares', () => {
    const draft = splitDraft(ids, {
      split_with: ['a', 'gone', 'b'],
      split_amounts: { a: 4000, gone: 1000, b: 2005 },
    });
    expect(draft).toEqual({
      splitWith: ['a', 'gone', 'b'],
      uneven: true,
      shareText: { a: '40.00', gone: '10.00', b: '20.05' },
      removed: [],
    });
    expect(checkSplit(draft, 7005).error).toBeNull();
  });

  it('drops former members from a plan, which would give a settled leaver a new debt once it is real', () => {
    const plan = { split_with: ['a', 'gone', 'b'], planned: true };
    expect(splitDraft(ids, plan).splitWith).toEqual(['a', 'b']);
  });

  it('loads a row with no stored shares as an even split', () => {
    for (const split_amounts of [undefined, null, {}]) {
      expect(splitDraft(ids, { split_with: ['a'], split_amounts })).toMatchObject({ uneven: false, shareText: {} });
    }
  });
});

describe('the payer of a stored expense', () => {
  it('is the payer while they are in the crew', () => {
    expect(storedPayer(ids, { paid_by: 'b' })).toBe('b');
    expect(formerPayerLabel(ids, { paid_by: 'b', paid_by_name: 'Bob' })).toBeNull();
  });

  it('is not chosen once they left, and the form can still name them', () => {
    expect(storedPayer(ids, { paid_by: 'gone' })).toBeNull();
    expect(formerPayerLabel(ids, { paid_by: 'gone', paid_by_name: 'Bob' })).toBe('Bob (left the crew)');
    expect(formerPayerLabel(ids, { paid_by: 'gone', paid_by_name: '' })).toBe('A former member (left the crew)');
  });
});

describe('formerSplitMembers', () => {
  it('lists who left the crew, by name only when they also paid', () => {
    const expense = { paid_by: 'gone', paid_by_name: 'Bob', split_with: ['a', 'gone', 'left'] };
    expect(formerSplitMembers(ids, expense)).toEqual([
      { userId: 'gone', name: 'Bob (left the crew)' },
      { userId: 'left', name: 'A former member (left the crew)' },
    ]);
    expect(formerSplitMembers(ids, { ...expense, split_with: ['a', 'b'] })).toEqual([]);
  });

  it('lists nobody for a plan, as its draft holds members only', () => {
    const plan = { paid_by: 'a', paid_by_name: 'Al', split_with: ['a', 'gone'], planned: true };
    expect(formerSplitMembers(ids, plan)).toEqual([]);
  });
});

describe('isDefaultSplit', () => {
  it('is everyone, evenly, in any order', () => {
    expect(isDefaultSplit(ids, splitDraft(ids))).toBe(true);
    expect(isDefaultSplit(ids, { splitWith: ['c', 'a', 'b'], uneven: false })).toBe(true);
  });

  it('is not an uneven split, part of the crew, or a split with a former member', () => {
    expect(isDefaultSplit(ids, startUneven(splitDraft(ids), 900))).toBe(false);
    expect(isDefaultSplit(ids, { splitWith: ['a', 'b'], uneven: false })).toBe(false);
    expect(isDefaultSplit(ids, { splitWith: ['a', 'b', 'gone'], uneven: false })).toBe(false);
    expect(isDefaultSplit(ids, { splitWith: [...ids, 'gone'], uneven: false })).toBe(false);
  });
});

describe('isSoloExpense', () => {
  it('is a new expense in a crew of one', () => {
    expect(isSoloExpense(['a'], 'a')).toBe(true);
    expect(isSoloExpense(['a'], 'a', null)).toBe(true);
  });

  it('is an edit that names only me', () => {
    expect(isSoloExpense(['a'], 'a', { paid_by: 'a', split_with: ['a'] })).toBe(true);
  });

  it('is not an edit whose payer has left', () => {
    expect(isSoloExpense(['a'], 'a', { paid_by: 'gone', split_with: ['a'] })).toBe(false);
  });

  it('is not an edit whose split holds a former member', () => {
    expect(isSoloExpense(['a'], 'a', { paid_by: 'a', split_with: ['a', 'gone'] })).toBe(false);
    expect(isSoloExpense(['a'], 'a', { paid_by: 'a', split_with: ['gone'] })).toBe(false);
  });

  it('is never true with two members, or before the members load', () => {
    expect(isSoloExpense(['a', 'b'], 'a')).toBe(false);
    expect(isSoloExpense([], 'a')).toBe(false);
  });
});

describe('isSplitOpen', () => {
  it('follows the user while the split can be saved', () => {
    expect(isSplitOpen(false, ids, null)).toBe(false);
    expect(isSplitOpen(true, ids, null)).toBe(true);
  });

  it('stays open while nobody is picked or the shares do not add up', () => {
    expect(isSplitOpen(false, [], null)).toBe(true);
    expect(isSplitOpen(false, ids, 'The amounts do not add up.')).toBe(true);
  });
});

describe('split draft steps', () => {
  it('adds and removes a person', () => {
    const without = toggleSplitMember(splitDraft(ids), 'b');
    expect(without.splitWith).toEqual(['a', 'c']);
    expect(toggleSplitMember(without, 'b').splitWith).toEqual(['a', 'c', 'b']);
  });

  it('starts uneven from the even shares, leftover cents first', () => {
    const draft = startUneven(splitDraft(ids), 1000);
    expect(draft.uneven).toBe(true);
    expect(draft.shareText).toEqual({ a: '3.34', b: '3.33', c: '3.33' });
  });

  it('splits by days, takes out people who are not there, and forgets them on an even split', () => {
    const byDays = splitByDays(startUneven(splitDraft(ids), 4000), 4000, days, 3);
    expect(byDays).toEqual({
      splitWith: ['a', 'b'],
      uneven: true,
      shareText: { a: '30.00', b: '10.00' },
      removed: ['c'],
    });
    expect(splitEvenly(byDays)).toMatchObject({ splitWith: ['a', 'b'], uneven: false, removed: [] });
  });

  it('leaves the split alone when nobody in it attends', () => {
    const draft = startUneven(splitDraft(['c']), 4000);
    expect(splitByDays(draft, 4000, days, 3)).toBe(draft);
  });
});

describe('canSplitByDays', () => {
  it('needs an uneven split, an amount, festival days and at least one answer', () => {
    const uneven = startUneven(splitDraft(ids), 4000);
    expect(canSplitByDays(uneven, 4000, days, 3)).toBe(true);
    expect(canSplitByDays(splitDraft(ids), 4000, days, 3)).toBe(false);
    expect(canSplitByDays(uneven, 0, days, 3)).toBe(false);
    expect(canSplitByDays(uneven, 4000, days, 0)).toBe(false);
    expect(canSplitByDays(toggleSplitMember(toggleSplitMember(uneven, 'b'), 'c'), 4000, days, 3)).toBe(false);
  });
});

describe('checkSplit', () => {
  it('reads the typed shares in cents and accepts them when they add up', () => {
    expect(checkSplit(startUneven(splitDraft(['a', 'b']), 1001), 1001)).toEqual({
      shares: [
        { userId: 'a', cents: 501 },
        { userId: 'b', cents: 500 },
      ],
      assigned: 1001,
      error: null,
    });
  });

  it('explains shares that do not add up or are missing, in the crew currency', () => {
    const draft = { ...splitDraft(['a', 'b']), uneven: true, shareText: { a: '10', b: '5' } };
    expect(checkSplit(draft, 2000, 'EUR').error).toContain('€15.00');
    expect(checkSplit({ ...draft, shareText: { a: '20' } }, 2000).error).toContain('above zero');
  });

  it('has no error for an even split or before an amount is typed', () => {
    expect(checkSplit(splitDraft(ids), 2000).error).toBeNull();
    expect(checkSplit(startUneven(splitDraft(ids), 0), 0).error).toBeNull();
  });
});
