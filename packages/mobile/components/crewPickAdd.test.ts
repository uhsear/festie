import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Source-level guards: mobile tests run in plain node with no RN render harness.
const read = (rel: string) => readFileSync(join(__dirname, '..', rel), 'utf8');

describe.each(['app/crew-plan.tsx', 'components/CrewSuggestionStrip.tsx'])('Add on a crewmate pick in %s', (file) => {
  const src = read(file);

  it('builds the clash message, offers Undo through removePick and toasts a failed save', () => {
    expect(src).toContain('crewPickAddedMessage(');
    expect(src).toContain('onUndo');
    expect(src).toContain('removePick(');
    expect(src).toContain('COPY.crewPickAdded.failed');
  });

  it('no longer swallows or only logs a rejected save', () => {
    expect(src).not.toContain('Add pick failed');
    expect(src).not.toMatch(/savePick\([^)]*\)\.catch\(\(\) => \{\}\)/);
  });
});
