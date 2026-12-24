import { describe, expect, it } from 'vitest';
// Source-level guard: mobile vitest has no RN renderer. The merge rules are unit tested in shared expenseEdit.test.ts.
import { read } from './read-source';

const src = read('components/CrewExpenses.tsx');

describe('saving an edited expense', () => {
  it('merges the form with the live row, so a change another member saved meanwhile is kept', () => {
    expect(src).toMatch(
      /const current = expenses\.find\(\(e\) => e\.id === editing\.id\);\s*const outcome = await updateExpense\(\s*crewId,\s*editing\.id,\s*mergeExpenseEdit\(memberIds, editing, current, request\),?\s*\);/,
    );
  });
});
