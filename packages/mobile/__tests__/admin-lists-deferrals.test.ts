import { describe, it, expect } from 'vitest';
import { read } from './read-source';

// Source-level guards for the mobile admin list deferrals (no RN renderer in mobile vitest).

describe('mobile admin lists deferrals', () => {
  it('audit search also applies after a pause in typing', () => {
    const src = read('app/admin/audit.tsx');
    expect(src).toContain('setTimeout(applySearch, SEARCH_DEBOUNCE_MS)');
  });
  it('users rows label the expand control instead of showing a chevron', () => {
    const src = read('app/admin/users.tsx');
    expect(src).not.toContain("'chevron-down'");
    expect(src).toContain("expanded ? 'Close' : 'Manage'");
  });
  it('org create errors sit under the field they name', () => {
    const src = read('app/admin/organizations.tsx');
    expect(src).toContain('error={nameError}');
    expect(src).toContain('error={websiteError}');
  });
  it('admin Find searches artists through the server and opens the Artists screen', () => {
    const src = read('app/admin/index.tsx');
    expect(src).toContain('searchArtists(artistNeedle)');
    expect(src).toContain('artists: artistNeedle');
    expect(src).toContain('/admin/artists?q=');
  });
  it('the selection bar is in flow, not absolute, and tells what the action does', () => {
    const src = read('components/admin/SelectionBar.tsx');
    expect(src).not.toContain("position: 'absolute'");
    expect(src).toContain('applies to every selected row');
    expect(read('app/admin/users.tsx')).not.toContain('selected.size > 0 ? 96');
  });
  it('the reject prompt keeps its guidance next to a server error', () => {
    expect(read('app/admin/artist-suggestions.tsx')).toContain('Reject stays off until you write one.');
  });
});
