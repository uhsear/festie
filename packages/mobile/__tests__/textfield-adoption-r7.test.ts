import { describe, expect, it } from 'vitest';
import { read } from './read-source';

// R4gaps-8: each raw TextInput left in these files has custom chrome TextField cannot draw; it must say why.
describe('raw TextInput justification (R4gaps-8)', () => {
  it.each(['components/FestivalList.tsx', 'components/picks/PicksSearchField.tsx', 'components/schedule/ScheduleControls.tsx'])(
    '%s explains each raw TextInput',
    (file) => {
      const lines = read(file).split('\n');
      lines.forEach((line, i) => {
        if (!/<TextInput\b/.test(line)) return;
        expect(lines[i - 1]).toContain('Raw TextInput on purpose');
      });
    },
  );
});
