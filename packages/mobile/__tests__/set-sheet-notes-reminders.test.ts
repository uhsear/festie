import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = readFileSync(join(__dirname, '..', 'app/set/[setId].tsx'), 'utf8');
const noteStatus = readFileSync(join(__dirname, '..', 'components/set-detail/NoteStatus.tsx'), 'utf8');
const styles = readFileSync(join(__dirname, '..', 'components/set-detail/styles.ts'), 'utf8');

describe('R4 set sheet note inputs', () => {
  it('locks and caps both note inputs like web', () => {
    expect(src.match(/editable=\{!readOnly\}/g)).toHaveLength(2);
    expect(src.match(/maxLength=\{NOTE_MAX_LENGTH\}/g)).toHaveLength(2);
  });
  it('announces save state on iOS and names the note in Retry', () => {
    expect(noteStatus).toContain('announceForAccessibility');
    expect(noteStatus).toContain('${RETRY_LABEL} saving ${noteLabel} note');
    expect(src).toContain('noteLabel="crew"');
    expect(src).toContain('noteLabel="personal"');
  });
});

describe('T3 mobile set sheet', () => {
  it('uses the shared note hook and the reminder delivery check', () => {
    expect(src).toContain('useDebouncedNote');
    expect(src).toContain('reminderDeliveryProblem');
  });
  it('does not swallow pick, reminder or note save errors', () => {
    expect(src).not.toMatch(/(savePick|saveReminder|saveNote)\([^)]*\)\.catch\(\(\) => \{\}\)/);
  });
  it('shows a failed reminder save inline, beside the chip that failed', () => {
    expect(src).toContain('SET_SHEET_COPY.status.reminderNotSaved');
    expect(src).toContain('setReminderFailed({ minutes })');
  });
  // Owner decision R6gaps-63: red for failed saves, amber for pending or offline.
  it('matches web note copy and uses danger, not amber, for save failures', () => {
    expect(noteStatus).toContain('>Not saved.<');
    expect(src + noteStatus).not.toContain('Note not saved.');
    expect(styles).toMatch(/statusWarn: \{[^}]*accent\.amber/);
    expect(styles).toMatch(/statusFailed: \{[^}]*colors\.text\.danger/);
    expect(noteStatus).toContain('style={styles.statusFailed}>Not saved.');
    expect(src).toContain('style={styles.statusFailed}>{SET_SHEET_COPY.status.reminderNotSaved}');
    expect(src.match(/style=\{styles\.statusWarn\}>\{deliveryMessage\}/g)).toHaveLength(2);
  });
  it('no longer manages its own note timers', () => {
    expect(src).not.toContain('clearTimeout(personalTimer');
  });
});
