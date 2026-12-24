import { describe, expect, it } from 'vitest';
// Source-level guards for the Money tab. Mobile vitest runs in plain node with no RN renderer, so
// these read the files directly. The rules and sentences are unit tested in shared
// expenseSplitDraft.test.ts and expenseView.test.ts.
import { read } from './read-source';

const src = read('components/CrewExpenses.tsx');
const between = (from: string, to: string) => src.slice(src.indexOf(from), src.indexOf(to, src.indexOf(from)));

describe('expense form: closed Paid by and Split between rows', () => {
  it('shows the payer and split chips only inside their opened row', () => {
    expect(src).toMatch(/\{payerOpen \? \(\s*<View style=\{styles\.chipGrid\}>/);
    expect(src).toMatch(/\{splitOpen \? \(\s*<>\s*<View style=\{styles\.chipGrid\}>/);
    expect(src).toContain('accessibilityState={{ expanded: splitOpen }}');
    expect(src).toContain('accessibilityState={payerLocked ? { disabled: true } : { expanded: payerOpen }}');
  });

  it('keeps the split row open while it holds the reason the form cannot be saved', () => {
    expect(src).toContain('const splitOpen = isSplitOpen(splitOpened, splitWith, shareProblem);');
    // Every edit inside the row opens it for good, so solving the problem does not close it mid-typing.
    expect(between('const changeSplit =', '};')).toContain('setSplitOpened(true);');
    expect(between('{splitOpen ? (', '{!uneven && splitWith.length > 0')).not.toContain('setSplit(');
  });

  it('opens the rows that differ from the defaults, on an edit and after a failed add', () => {
    expect(between('const openChangedRows =', '};')).toMatch(
      /setPayerOpened\(payer !== currentUserId\);\s*setSplitOpened\(!isDefaultSplit\(memberIds, from\)\);/,
    );
    expect(between('const startEdit =', '};\n')).toContain('openChangedRows(e.paid_by,');
    expect(between('.catch(() => {\n        setDescription', '});')).toContain(
      'openChangedRows(snapshot.paidBy, snapshot.split);',
    );
    expect(between('const reset =', '};')).toMatch(/setPayerOpened\(false\);\s*setSplitOpened\(false\);/);
  });

  it('leaves the rows out for a crew of one only while they hold the defaults', () => {
    expect(src).toMatch(
      /const solo =\s*isSoloExpense\(memberIds, currentUserId, editing\) && paidBy === currentUserId && isDefaultSplit\(memberIds, split\);/,
    );
    expect(src).toContain('{solo ? null : (');
  });

  it('shows the amount each person pays while the split row is closed', () => {
    expect(src).toMatch(/<\/>\s*\) : null\}\s*\{!uneven && splitWith\.length > 0 && amt > 0 \? \(/);
  });
});

describe('expense list', () => {
  it('offers the filter only when something is planned, and falls back to the spent list', () => {
    expect(src).toContain("const shownView = hasPlanned ? view : 'actual';");
    expect(src).toMatch(/const filterRow = hasPlanned \? \(\s*<View style=\{styles\.filterRow\}>/);
    expect(src).toContain('selectVisibleExpenses(expenses, shownView)');
    expect(src).toContain("shownView !== 'planned' && payments.length > 0");
    expect(src).toContain('Nothing spent yet.');
  });

  it('draws the filter under the totals in one column, and over the list beside them', () => {
    const inFlow = src.indexOf('{paneWidth === null ? filterRow : null}');
    expect(inFlow).toBeGreaterThan(src.indexOf('Planned (budget)</Text>'));
    expect(inFlow).toBeLessThan(src.indexOf('>Payments to confirm</Text>'));
    expect(between('const list = (', '{expenses.length === 0')).toContain('{paneWidth === null ? null : filterRow}');
    expect(src.match(/\bfilterRow : null\}|: filterRow\}/g)).toHaveLength(2);
  });

  it('gives a row one menu instead of a pencil next to a bin', () => {
    expect(src).not.toContain('trash-outline');
    expect(src).toMatch(/\{canRemove \? \(\s*<RowActions\s+name=\{e\.description\}/);
    expect(src).toMatch(/\) : canEdit \? \(\s*<AppPressable\s+onPress=\{\(\) => startEdit\(e\)\}/);
    expect(src).toContain("onSelect={(key) => (key === 'edit' ? startEdit(e) : handleRemove(e))}");
    expect(src).toContain('onLongPress: () => handleRemove(e)');
  });

  it('lets the payer line wrap once', () => {
    expect(src).toContain('<Text style={styles.expenseMeta} numberOfLines={2}>');
  });
});

describe('RowActions', () => {
  it('names the row and uses the system action sheet on iOS, SheetShell on Android', () => {
    const actions = read('components/RowActions.tsx');
    expect(actions).toContain('accessibilityLabel={`More actions for ${name}`}');
    expect(actions).toContain('ActionSheetIOS.showActionSheetWithOptions');
    expect(actions).toMatch(/Platform\.OS !== 'ios' \? \(\s*<SheetShell/);
  });
});

describe('failed expense add', () => {
  it('waits for the form to be free before it hands the draft back, and says so', () => {
    const addAtOnce = between('const addAtOnce =', 'const handleAdd =');
    expect(addAtOnce).toMatch(/await formTurn\.wait\(\);[\s\S]*?throw err;[\s\S]*?\.catch\(\(\) => \{\s*setDescription/);
    expect(addAtOnce).toContain('comes back in Money when the open expense form closes');
    // Another row cannot take the form while a save that will reset it runs.
    expect(between('const startEdit =', '};\n')).toContain('if (busy) return;');
    expect(src).toContain('useEffect(() => formTurn.setOpen(showForm), [formTurn, showForm]);');
  });
});

describe('expense form that outlives its screen', () => {
  it('keeps the draft, the turn and a running save when the Money tab unmounts', () => {
    expect(src).toContain('const form = `expense-form:${currentUserId}:${crewId}`;');
    const fields = ['open', 'turn', 'description', 'amount', 'category', 'planned', 'split', 'editing', 'paidBy'];
    for (const field of [...fields, 'payerOpened', 'splitOpened', 'busy']) {
      expect(src).toMatch(new RegExp(`useKeptState(<[^(]+>)?\\(\`\\$\\{form\\}:${field}\``));
    }
  });

  it('cannot be closed while a save runs, so the late reset cannot wipe a returned draft', () => {
    expect(between('<View style={styles.formHeader}>', '</AppPressable>')).toMatch(
      /onPress=\{reset\}\s*disabled=\{busy\}[\s\S]*accessibilityState=\{\{ disabled: busy \}\}/,
    );
  });
});
