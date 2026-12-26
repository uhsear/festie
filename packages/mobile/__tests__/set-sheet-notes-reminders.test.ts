import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = readFileSync(join(__dirname, '..', 'app/set/[setId].tsx'), 'utf8');
const noteStatus = readFileSync(join(__dirname, '..', 'components/set-detail/NoteStatus.tsx'), 'utf8');
const styles = readFileSync(join(__dirname, '..', 'components/set-detail/styles.ts'), 'utf8');

describe('R4 set sheet note inputs', () => {
  it('locks and caps the note input like web', () => {
    expect(src.match(/editable=\{!readOnly\}/g)).toHaveLength(1);
    expect(src.match(/maxLength=\{NOTE_MAX_LENGTH\}/g)).toHaveLength(1);
  });
  it('announces save state on iOS and names the note in Retry', () => {
    expect(noteStatus).toContain('announceForAccessibility');
    expect(noteStatus).toContain('${RETRY_LABEL} saving personal note');
  });
  it('says the same as web when the note also changed on another device, in the line and to VoiceOver', () => {
    expect(noteStatus.match(/SET_SHEET_COPY\.status\.noteJoined/g)).toHaveLength(1);
    expect(noteStatus).toMatch(/status === 'tooLong'[^;]*styles\.statusFailed[^;]*SET_SHEET_COPY\.status\.noteTooLong/);
    expect(noteStatus).toMatch(/announceForAccessibility\([^;]*SET_SHEET_COPY\.status\.noteTooLong[^;]*lineOf\(status\)/);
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
  // The rule itself is tested in shared reminderSchedule.test.ts.
  it('locks a reminder chip whose time has passed, but never one that a tap clears', () => {
    expect(src).toContain('getSetTimeBounds(set, days, timeZone)?.startMs');
    expect(src).toContain('canFire={reminderCanFire(startMs, minutes, nowMs)}');
    expect(src).toContain('const clears = active && !isDefault;');
    expect(src).toContain('const locked = disabled || (!canFire && !clears);');
    expect(src).toContain('disabled={locked}');
    expect(src).toContain('accessibilityState={{ selected: active, disabled: locked }}');
  });
  it('checks the time again on a tap and on Retry, before the save', () => {
    const guard = src.indexOf('if (minutes != null && !reminderCanFire(startMs, minutes)) return;');
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(src.indexOf('saveReminder(currentFestival.id, set.id, minutes)'));
  });
  it('no longer manages its own note timers', () => {
    expect(src).not.toContain('clearTimeout(personalTimer');
  });
});
