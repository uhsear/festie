import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Source-level guards: mobile tests run in plain node with no RN render harness.
const wrap = readFileSync(join(__dirname, '..', 'app/wrap.tsx'), 'utf8');

describe('mobile Crew Wrap awards', () => {
  it('reads award wording from @festie/shared and defines none locally', () => {
    expect(wrap).toContain('crewAwardRows');
    expect(wrap).toMatch(/import \{[^}]*crewAwardRows[^}]*\} from '@festie\/shared\/utils'/);
    expect(wrap).not.toMatch(/Planned the most sets|Offered rides|Ran the polls/);
  });

  it('renders a named list and hides it when there are no awards', () => {
    expect(wrap).toContain('awardRows.length > 0');
    expect(wrap).toContain('accessibilityLabel="Crew awards"');
  });
});
