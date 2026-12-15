import { describe, it, expect } from 'vitest';
import { read } from './read-source';

// Source-level guard for R6-213 (no RN renderer in mobile vitest): restoring a deleted festival asks first.

describe('admin restore confirm r7', () => {
  const src = read('app/admin/index.tsx');
  it('the Restore button only opens the confirm, it does not restore', () => {
    expect(src).toContain('onPress={() => setPendingRestore(f)}');
    expect(src).not.toContain('onPress={() => void onRestore(f)}');
  });
  it('the dialog names the festival, says "Are you sure?" and restores on confirm', () => {
    expect(src).toMatch(/visible=\{pendingRestore !== null\}/);
    expect(src).toContain('title="Are you sure?"');
    expect(src).toContain('comes back as a draft or published');
    expect(src).toContain('onConfirm={() => pendingRestore && void onRestore(pendingRestore)}');
  });
  it('keeps the busy state while restoring and clears the pending festival after', () => {
    expect(src).toContain('busy={restoringId !== null}');
    expect(src).toMatch(/setRestoringId\(null\);\s*setPendingRestore\(null\);/);
  });
});
