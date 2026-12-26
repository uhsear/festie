import { describe, it, expect } from 'vitest';
import { read } from './read-source';

describe('admin artists round 5', () => {
  it('row saves keep the scroll position; errors still scroll up', () => {
    const hook = read('components/admin/useNoticeScroll.ts');
    expect(hook).toContain('opts?.keepPosition && !notice.error');
    for (const name of ['festival-links', 'artists']) {
      expect(read(`app/admin/${name}.tsx`)).toContain('{ keepPosition: true }');
    }
  });

  it('festival-links and artists hold Back while a draft has changes', () => {
    for (const name of ['festival-links', 'artists']) {
      const src = read(`app/admin/${name}.tsx`);
      // Without the admin role the list and the question are gone, so Back must not be held there.
      expect(src).toMatch(/useUnsavedGuard\(hasArtistEdits\(drafts, artists( \?\? \[\])?\) && isAdmin\)/);
      expect(src).toContain('{leaveDialog}');
    }
    // unsaved-guard-router.test.tsx runs the hook on the real router.
    expect(read('components/admin/useUnsavedGuard.tsx')).toContain('usePreventRemove(');
  });

  it('artist review pages to the top, validates typed links and explains the empty queue', () => {
    const src = read('app/admin/artist-review.tsx');
    expect(src).toContain('scrollToOffset({ offset: 0, animated: false })');
    expect(src).toContain('isHttpsUrl(typedUrl)');
    expect(src).toContain('<EmptyState');
    expect(src).toContain('import a research batch');
  });

  it('artist suggestions ask for the reject note in a dialog, not on every card', () => {
    const src = read('app/admin/artist-suggestions.tsx');
    expect(src).toContain('<PromptDialog');
    expect(src).not.toContain('Write why to reject');
    expect(src).not.toContain('LabeledTextInput');
  });

  it('shows the reject failure under the note field, not inside the dialog message', () => {
    const src = read('app/admin/artist-suggestions.tsx');
    expect(src).toContain('error={rejectError}');
    expect(src).not.toContain('Your note is kept');
    const dialog = read('components/admin/PromptDialog.tsx');
    expect(dialog).toContain('error?: string | null;');
    expect(dialog).toContain('error={error}');
    expect(dialog).toContain("if (visible) setValue('');");
  });
});
