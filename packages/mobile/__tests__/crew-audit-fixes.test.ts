import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import { crewCopy } from '@festie/shared/utils';
import { read as readSource } from './read-source';

const read = (...p: string[]) => readFileSync(join(__dirname, '..', ...p), 'utf8');
const crew = readSource('app/(tabs)/crew.tsx');

describe('crew switcher sheet keyboard', () => {
  it('lifts the sheet above the keyboard', () => {
    expect(read('components', 'CrewSwitcherSheet.tsx')).toContain('keyboardAvoiding');
    const shell = read('components', 'SheetShell.tsx');
    expect(shell).toContain('KeyboardAvoidingRoot');
    const root = read('components', 'KeyboardAvoidingRoot.tsx');
    expect(root).toContain('KeyboardAvoidingView');
    expect(root).toContain('behavior="padding"');
    expect(root).toContain('useKeyboardInset');
  });
});

describe('crew bottom sheets clear the home indicator', () => {
  it.each(['CrewSwitcherSheet', 'HandOverSheet', 'FestivalChoiceSheet', 'InviteQRSheet'])('%s adds insets.bottom', (name) => {
    expect(read('components', `${name}.tsx`)).toContain('<SheetShell');
    const shell = read('components', 'SheetShell.tsx');
    expect(shell).toContain('useSafeAreaInsets');
    expect(shell).toContain('paddingBottom: t.spacing[5] + insets.bottom');
  });
});

describe('user-typed crew text wraps instead of clipping', () => {
  const lines = (file: string, style: string) =>
    [...read('components', file).matchAll(new RegExp(`styles[.]${style}[}][^>]*numberOfLines=[{]([0-9])[}]`, 'g'))].map((m) => Number(m[1]));
  it.each([
    ['CrewPolls.tsx', 'optionPickText', 2],
    ['CrewMeetingPoints.tsx', 'pointLabel', 2],
    ['CrewMeetingPoints.tsx', 'pointLocation', 3],
    ['CrewMeetingPoints.tsx', 'pointStage', 2],
    ['CrewStatus.tsx', 'statusRowTarget', 2],
    ['CrewPacking.tsx', 'itemLabel', 2],
    ['CrewRides.tsx', 'itemLabel', 2],
  ] as const)('%s %s allows %i lines', (file, style, n) => {
    expect(lines(file, style)).toContain(n);
  });
  it('an expense shows the whole of what it was for, in the row and in its sheet', () => {
    expect(read('components', 'CrewExpenses.tsx')).toMatch(/<ExpenseRow\s+item=\{e\}\s+name=\{e\.description\}/);
    const row = read('components', 'crew', 'ExpenseRow.tsx');
    expect(row).toMatch(/<Row\s[\s\S]*?name=\{name\}/);
    expect(row).toContain('<SheetShell visible={open} onClose={onClose} title={e.name}');
    // Row and SheetTitle draw a string name without a line limit.
    for (const file of ['Row.tsx', 'SheetTitle.tsx', 'crew/ExpenseRow.tsx']) expect(read('components', file), file).not.toContain('numberOfLines');
  });
  it('CrewPollCard shows a whole option and voter line so the voter can read what they pick', () => {
    const src = read('components', 'CrewPollCard.tsx');
    expect(lines('CrewPollCard.tsx', 'optionText')).toEqual([]);
    expect(lines('CrewPollCard.tsx', 'voterLine')).toEqual([]);
    expect(src).toContain('<Text style={styles.optionText}>');
  });
});

describe('crew tab behaviour fixes', () => {
  it('sends a festival mismatch to the compare grid', () => {
    expect(crew).toContain("router.push('/crew-compare')");
    expect(crew).toContain('numberOfLines={2}>');
  });
  it('opens the expense form in a sheet, with its main button in the pinned footer', () => {
    expect(crew).toContain('ref={moneyScrollRef}');
    expect(read('components', 'CrewExpenses.tsx')).toMatch(
      /<CrewFormSheet\s+visible=\{showForm\}[\s\S]*?footer=\{\s*<>\s*<Button\s+label=\{editing \? 'Save changes' : 'Add'\}/,
    );
  });
  it('clears the store error on tab change', () => {
    expect(crew).toMatch(/onTabChange=\{\(tab\) => \{\s*setError\(null\);/);
  });
  it('loads no overlap list of its own: Compare schedules is the one comparison', () => {
    expect(crew).not.toContain('loadOverlap');
    expect(crew).toContain('testID="crew-action-compare-grid"');
  });
  it('confirms leave and delete', () => {
    expect(crewCopy.left('Squad')).toBe('You left Squad');
    expect(crewCopy.deleted('Squad')).toBe('Deleted Squad');
    expect(crew).toContain('crewCopy.left(crewName)');
    expect(crew).toContain('crewCopy.deleted(crewName)');
  });
  it('bounds the check-in cached fix age', () => {
    expect(read('components', 'CrewCheckIn.tsx')).toContain('getLastKnownPositionAsync({ maxAge: 5 * 60_000 })');
  });
});

describe('expense edit while the form is open', () => {
  it('needs no scroll to a sheet', () => {
    const src = readFileSync(join(__dirname, '../components/CrewExpenses.tsx'), 'utf8');
    expect(src).not.toMatch(/onFormShown|scrollOnLayout|formY/);
  });
  it('replaces the whole split, so the note about removed people does not carry over to the next row', () => {
    const src = readFileSync(join(__dirname, '../components/CrewExpenses.tsx'), 'utf8');
    expect(src).toMatch(/const startEdit = [\s\S]*?setSplit\(splitDraft\(memberIds, e\)\);[\s\S]*?const handleAmountChange/);
  });
});

describe('crew exits show what they forgive', () => {
  it('kick, leave, delete and hand-over confirms append the forgiven-amounts notice', () => {
    expect(crew).toContain("exitNotice(crewId, member.userId");
    expect(crew).toContain("exitNotice(crewId, user.id, null, 'leave')");
    expect(crew).toContain("exitNotice(crewId, user.id, null, 'delete')");
    expect(crew).toContain("exitNotice(crewId, selfId, null, 'leave')");
    expect(crew).toContain('notice={handOverNotice}');
    expect(read('components', 'HandOverSheet.tsx')).toContain('crewCopy.handOverBody} ${notice}');
  });
});
