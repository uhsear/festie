import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Source-level guards: mobile tests run in plain node with no RN render harness.
const read = (rel: string) => readFileSync(join(__dirname, '..', rel), 'utf8');

// The clash message, the removal on Undo and both failures are tested in shared's useCrewPickAdd.test.ts.
describe.each(['app/crew-plan.tsx', 'app/crew-compare.tsx', 'components/CrewSuggestionStrip.tsx'])('Add on a crewmate pick in %s', (file) => {
  const src = read(file);

  it('adds only through the shared hook, and toasts its message with Undo and its errors', () => {
    expect(src).toContain('useCrewPickAdd(');
    expect(src).toContain('void addPick(');
    expect(src).not.toContain('usePicks(');
    expect(src).toContain("showToast(message, { kind: 'success', onUndo })");
    expect(src).toContain("showToast(mapErrorToUserMessage(err, fallback), { kind: 'error' })");
  });

  it('no longer swallows or only logs a rejected save', () => {
    expect(src).not.toContain('Add pick failed');
    expect(src).not.toMatch(/savePick\([^)]*\)\.catch\(\(\) => \{\}\)/);
  });
});
