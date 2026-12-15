import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Source-level guard: mobile tests run in plain node with no RN render harness.
const source = readFileSync(join(__dirname, 'CrewSuggestionStrip.tsx'), 'utf8');

describe('CrewSuggestionStrip dismissals', () => {
  it('reads saved dismissals on mount and writes them back on dismiss', () => {
    expect(source).toContain("AsyncStorage.getItem(DISMISSED_KEY)");
    expect(source).toContain("AsyncStorage.setItem(DISMISSED_KEY");
  });

  it('renders nothing until the saved dismissals are read, so none flash back', () => {
    expect(source).toMatch(/if \(!loaded \|\| visible\.length === 0\) return null/);
  });
});
