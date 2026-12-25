// Source-level guards for the organizer tools, the verified-alert confirm and the stale save of the mobile festival editor
// (no RN renderer in mobile vitest). Behaviour of the shared helpers is covered in packages/shared.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MANAGE_EDIT_COPY } from '@festie/shared/constants/manageEditCopy';
import { clearEditBackup, loadEditBackup, saveEditBackup } from '@festie/shared/services';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const screen = read('app/admin/festival-edit.tsx');
const card = read('components/admin/festival-edit/FestivalStatusCard.tsx');

describe('organizer tools on the status card', () => {
  it('keeps the admin tools and adds Announcements for an admin', () => {
    expect(card).toContain("{ label: 'Festival artists'");
    expect(card).toContain("pathname: '/admin/festival-announcements'");
    expect(card).toContain("{ id: editingId, scope: 'admin', name: festivalName }");
  });

  it('scopes each organizer tool to manage', () => {
    expect(card).toContain("params: { id, scope: 'manage', orgId: o.orgId }");
    expect(card).toContain("pathname: '/admin/festival-map', params: { id, scope: 'manage' }");
    expect(card).toContain("pathname: '/admin/festival-preview', params: { id, scope: 'manage' }");
    expect(card).toContain("params: { id, scope: 'manage', name, pushAllowed: o.verified ? '1' : '0' }");
  });

  it('shows write tools only to a member who can write, and Announcements only to an owner of a live festival in an active organization', () => {
    expect(card).toContain('...(o.canWrite ?');
    expect(card).toContain("o.isOwner && o.view.state === 'live' && o.orgActive");
    expect(card).toContain('MANAGE_EDIT_COPY.announcementsLockedOwner');
    expect(card).toContain('MANAGE_EDIT_COPY.announcementsLockedMember');
  });

  it('shows Interest only to a verified owner of a live festival, like web interestOpen', () => {
    expect(card).toContain("o.isOwner && o.verified && o.view.state === 'live'");
    expect(card).toContain("label: ORGANIZER_COPY.interest, pathname: '/manage/interest', params: { id, name }");
  });

  it('scopes the checklist buttons and the map editor', () => {
    expect(card).toContain("params: organizer ? { id: editingId, scope: 'manage', orgId: organizer.orgId }");
    expect(card).toContain("item.key === 'pins'");
    expect(screen).toContain("...(manage ? { scope: 'manage' } : {})");
  });

  it('passes the org fields through the organizer prop', () => {
    for (const field of ['canWrite: !readOnly', 'orgId: org?.id ?? orgId', 'verified: org?.verified === true', 'orgActive,']) {
      expect(screen).toContain(field);
    }
  });

  it('words the lock notes like the web page', () => {
    expect(MANAGE_EDIT_COPY.announcementsLockedOwner).toBe('Announcements unlock once the festival is published and your organization is active.');
    expect(MANAGE_EDIT_COPY.announcementsLockedMember).toBe('Only an owner of your organization can send announcements.');
  });
});

describe('verified organization alert confirm', () => {
  it('sends a dry run first and asks before the real save', () => {
    expect(screen).toContain('manage && org?.verified && notifyPickers && !confirmRemovals && !alertConfirmed');
    expect(screen).toContain('{ ...payload, notify: true, dryRun: true }');
    expect(screen).toContain('describeAlertConfirm(notice.people, dry?.runsLeft)');
    expect(screen).toContain('send(pending.payload, false, true)');
    expect(MANAGE_EDIT_COPY.alertConfirmTitle).toBe('Tell people about this change?');
  });
});

describe('stale save', () => {
  it('keeps the edits on the device through a write-through adapter and offers Reload and Show their version', () => {
    expect(screen).toContain('saveEditBackup(backupStorage, userId, editingId, form, new Date(), original)');
    expect(screen).toContain('AsyncStorage.getItem(key)');
    expect(screen).toContain('AsyncStorage.setItem(k, v)');
    expect(screen).toContain('AsyncStorage.removeItem(k)');
    expect(screen).toContain('describeVersionDifferences(latest');
    expect(screen).toContain('MANAGE_EDIT_COPY.reload');
    expect(screen).toContain('MANAGE_EDIT_COPY.showTheirVersion');
  });

  it('offers Restore my edits or Discard them, and clears the backup on save, discard and drop', () => {
    expect(screen).toContain('MANAGE_EDIT_COPY.restoreEdits');
    expect(screen).toContain('MANAGE_EDIT_COPY.discardKeptEdits');
    expect(screen.match(/clearEditBackup\(backupStorage, userId, editingId\)/g)?.length).toBeGreaterThanOrEqual(4);
  });

  it('restores only the edits, and asks first when a teammate changed the same thing', () => {
    expect(screen).toContain('mergeFestivalEdits(kept.base as FormState, mine, form)');
    expect(screen).toContain('if (conflicts.length > 0 && !theirVersion) {');
    expect(screen).toContain('MANAGE_EDIT_COPY.restoreAnyway');
    expect(screen).toContain('MANAGE_EDIT_COPY.restoreConflictTitle');
  });

  it('blocks Submit for review by the shared rule, on the saved festival', () => {
    expect(screen).toContain('submitBlockers(checklist, original)');
    expect(screen).toContain('submitBlockedHint(openItems, original)');
  });

  it('round-trips a form through the shared helpers on a synchronous map', () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
      removeItem: (k: string) => void map.delete(k),
    };
    expect(saveEditBackup(storage, 'u1', 'f1', { name: 'Mine' })).toBe(true);
    expect(loadEditBackup(storage, 'u1', 'f1')?.form).toEqual({ name: 'Mine' });
    clearEditBackup(storage, 'u1', 'f1');
    expect(loadEditBackup(storage, 'u1', 'f1')).toBeNull();
  });

  it('keeps what was typed after the refused save before Reload replaces the form', () => {
    const reload = screen.slice(screen.indexOf('const reloadAfterStale = async'), screen.indexOf('const showTheirVersion = async'));
    const kept = reload.indexOf('saveEditBackup(backupStorage, userId, editingId, form, new Date(), original)');
    expect(kept).toBeGreaterThan(-1);
    expect(kept).toBeLessThan(reload.indexOf('setTouched(false)'));
    expect(kept).toBeLessThan(reload.indexOf('await load()'));
  });

  it('words the kept-edits notice like the web banner', () => {
    expect(MANAGE_EDIT_COPY.keptEdits('3:05 PM')).toBe('Your edits from 3:05 PM were kept on this device when someone else saved first.');
    expect(MANAGE_EDIT_COPY.keptEdits()).toBe('Your edits were kept on this device when someone else saved first.');
  });
});
