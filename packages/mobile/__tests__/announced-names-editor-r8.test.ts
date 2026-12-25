import { describe, expect, it } from 'vitest';
import { read } from './read-source';
import { buildRowActions } from '../app/admin/festivalEditState';
import { ANNOUNCED_NAMES_COPY } from '@festie/shared/constants/announcedNamesCopy';

const edit = read('app/admin/festival-edit.tsx');
const section = read('components/admin/festival-edit/AnnouncedNamesSection.tsx');
const actions = read('components/admin/festival-edit/AnnouncedNameRowActions.tsx');

describe('announced names editor (R4-291, R6-244)', () => {
  it('the save body carries the lineup only when it changed, and only for an edit', () => {
    expect(edit).toContain('const lineupToSend = editingId ? lineupForSave(form, original) : undefined;');
    expect(edit).toContain('...(lineupToSend ? { lineup: lineupToSend } : {})');
    // The dry-run and the stale-save paths re-use the same payload, so they carry it too.
    expect(edit).toContain('{ ...payload, notify: true, dryRun: true }');
    expect(edit).toContain('saveEditBackup(backupStorage, userId, editingId, form, new Date(), original)');
  });

  it('the save body carries a set poster name only when it is set, because null clears the stored one', () => {
    expect(edit).toContain('...(s.displayName ? { displayName: s.displayName } : {})');
  });

  it('the loaded lineup goes into the form as the server returned it', () => {
    expect(edit).toContain('...(Array.isArray(full.lineup) ? { lineup: full.lineup } : {})');
  });

  it('interest counts load for admins only, for a published festival with a lineup', () => {
    expect(edit).toMatch(/if \(!manage && full\.publishedAt && Array\.isArray\(full\.lineup\) && full\.lineup\.length > 0\) \{\s*getLineupInterest\(editingId\)/);
  });

  it('artist matching runs in admin scope only', () => {
    expect(edit).toContain('canMatch={!manage}');
    expect(section).toContain('!canMatch');
  });

  it('a viewer cannot edit: readOnly reaches the section and hides the row actions', () => {
    expect(edit).toContain('readOnly={readOnly}');
    expect(section).toContain('const editable = !readOnly;');
    expect(section).toContain('editable={editable}');
    expect(section).toMatch(/\{editable \? \(\s*<AnnouncedNameRowActions/);
    expect(section).toMatch(/\{editable \? \(\s*<View style=\{styles\.buttonRow\}>/);
  });

  it('every row has a "More actions for <name>" button; iOS uses ActionSheetIOS, Android the SheetShell list', () => {
    expect(ANNOUNCED_NAMES_COPY.moreActions('Kaskade')).toBe('More actions for Kaskade');
    expect(actions).toContain('accessibilityLabel={COPY.moreActions(name)}');
    expect(actions).toContain("import { ActionSheetIOS, Platform");
    expect(actions).toContain('ActionSheetIOS.showActionSheetWithOptions');
    expect(actions).toContain("Platform.OS !== 'ios'");
    expect(actions).toContain("import SheetShell from '../../SheetShell'");
  });

  it('destructive actions ask first through ConfirmDialog', () => {
    expect(section).toContain("import ConfirmDialog from '../ConfirmDialog'");
    expect(section).toMatch(/case 'remove':\s*return requestRemoval\(\[index\]\)/);
    expect(section).toContain('requestRemoval(lineup.map((_, i) => i))');
    expect(section).toMatch(/if \(sets === 0\) return applyCancelled\(index, on\);\s*setConfirm\(/);
    expect(buildRowActions({ cancelled: false, canCopy: true }).filter((a) => a.destructive).map((a) => a.key)).toEqual(['cancel', 'remove']);
  });

  it('row actions follow the web rules', () => {
    const keys = (o: { cancelled: boolean; canCopy: boolean }) => buildRowActions(o).map((a) => a.key);
    expect(keys({ cancelled: false, canCopy: true })).toEqual(['rename', 'posterName', 'tier', 'day', 'cancel', 'copyToDay', 'matchesSet', 'remove']);
    expect(keys({ cancelled: false, canCopy: false })).not.toContain('copyToDay');
    expect(keys({ cancelled: true, canCopy: true })).toEqual(['rename', 'posterName', 'tier', 'day', 'restore', 'remove']);
  });

  it('the section reuses the shared lineup helpers and the copy file is imported by path', () => {
    for (const name of ['parseLineupText', 'parseLineupJson', 'mergeLineupPaste', 'describeMerge', 'describeParse', 'findNearMatches', 'coverLineup', 'lineupNotices', 'matchCandidateSets', 'lineupToText']) {
      expect(section).toContain(name);
    }
    expect(section).toContain("from '@festie/shared/constants/announcedNamesCopy'");
    expect(read('../shared/src/constants/index.ts')).not.toContain('announcedNamesCopy');
  });

  it('keeps the ratchets: no micro text, retry uses RETRY_LABEL', () => {
    expect(section + actions).not.toMatch(/typeStyle\('micro'/);
    expect(ANNOUNCED_NAMES_COPY.artists.retry).toBe('Try again');
  });
});
