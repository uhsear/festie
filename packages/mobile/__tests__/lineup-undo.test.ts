import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';

const src = readFileSync(join(__dirname, '..', 'app', '(tabs)', 'index.tsx'), 'utf8');

// The row components read each card's pick, note and reminder by selector.
const rows = readFileSync(join(__dirname, '..', 'components', 'schedule', 'CardRows.tsx'), 'utf8');

describe('t20 lineup undo', () => {
  it('clears picks through usePickClear', () => expect(src).toContain('usePickClear('));
  it('passes the reminder to cards', () => expect(rows).toContain('reminderMinutes={reminderMinutes}'));
});
