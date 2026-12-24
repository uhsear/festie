// Source-level guards for the organizer mode of the mobile festival editor (no RN renderer in mobile vitest).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MANAGE_EDIT_COPY } from '@festie/shared/constants/manageEditCopy';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const screen = read('app/admin/festival-edit.tsx');
const card = read('components/admin/festival-edit/FestivalStatusCard.tsx');

describe('festival editor, organizer scope', () => {
  it('reads the scope and org from the route', () => {
    expect(screen).toContain("scopeParam === 'manage' ? 'manage' : 'admin'");
    expect(screen).toContain('scope: scopeParam, orgId');
  });

  it('sends every read and write through the scoped service functions, never raw api', () => {
    expect(screen).not.toMatch(/\bapi\.(get|put|post|delete)/);
    for (const call of [
      'fetchAdminFestival(editingId, scope)',
      'fetchDeleteImpact(editingId, scope)',
      'updateAdminFestival(editingId, body, scope)',
      'deleteAdminFestival(editingId, scope)',
      'publishFestival(editingId, scope)',
      'createManageFestival({ ...payload, organizationId: org?.id })',
    ]) {
      expect(screen).toContain(call);
    }
  });

  it('gates on the org role, with viewers and suspended organizations read-only', () => {
    expect(screen).toContain('canEditOrgFestival(orgRole)');
    expect(screen).toContain("org?.status !== 'suspended'");
    expect(screen).not.toContain('pointerEvents');
    expect(screen).toContain('{readOnly ? null : <View');
    expect(screen).toContain("roleUnknown ? 'Festival' : readOnly ? 'View festival' : 'Edit festival'");
  });

  it('shows a clear EmptyState when the server refuses', () => {
    expect(screen).toContain('err.status === 403 || err.status === 404');
    expect(screen).toContain('MANAGE_EDIT_COPY.noAccessTitle');
  });

  it('submits and withdraws instead of publishing for an unverified organization', () => {
    expect(screen).toContain('await submitForReview(editingId)');
    expect(screen).toContain('await withdrawReview(editingId)');
    expect(screen).toContain('submitsForReview = manage && !org?.verified');
    expect(card).toContain('MANAGE_EDIT_COPY.withdraw');
    expect(card).toContain('organizer.view.text');
  });

  it('locks Withdraw while the form has unsaved edits, because a withdraw reloads the form', () => {
    expect(card).toContain('disabled={organizer.busy || organizer.dirty}');
    expect(screen).toMatch(/busy,\s*dirty,/);
    // Same count that enables Save: an edit that was undone must not lock Withdraw with nothing to save.
    expect(screen).toContain('const dirty = changes.total > 0;');
  });

  it('shows the stale-save message of a 409', () => {
    expect(screen).toContain("err.code === 'FESTIVAL_CHANGED'");
    expect(screen).toContain('describeStaleSave(err.details)');
  });

  it('keeps the admin-only tools off the organizer card, which has its own scoped tools', () => {
    expect(card).toContain('editingId && !organizer');
    expect(card).toContain('editingId && organizer');
  });

  it('copy is plain and matches the web panel', () => {
    expect(MANAGE_EDIT_COPY.submit).toBe('Submit for review');
    expect(MANAGE_EDIT_COPY.role('Acme', 'editor')).toBe('Acme. You are an editor.');
    expect(MANAGE_EDIT_COPY.role('Acme', 'viewer')).toBe('Acme. You are a viewer.');
    expect(MANAGE_EDIT_COPY.role('Acme', 'owner')).toBe('Acme. You are an owner.');
  });
});
