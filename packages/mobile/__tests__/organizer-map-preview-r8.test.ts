import { describe, it, expect } from 'vitest';
import { read } from './read-source';

describe('organizer map editor and preview (manage scope)', () => {
  const map = read('app/admin/festival-map.tsx');

  it('map editor loads and saves through the scope, not a fixed /admin', () => {
    expect(map).toContain("scopeParam === 'manage' ? 'manage' : 'admin'");
    expect(map).toContain('api.get<FestivalDetail>(`/${scope}/festivals/${editingId}`)');
    expect(map).toContain('api.put<void>(`/${scope}/festivals/${editingId}`, payload)');
    expect(map).not.toContain('`/admin/festivals/${editingId}`');
  });

  it('keeps the map edits when someone else saved first, and asks before it replaces their map', () => {
    expect(map).toContain("err.code === 'FESTIVAL_CHANGED') await rebaseOnLatest(detail)");
    expect(map).toContain('rebaseMapForm(base,');
    expect(map).toContain('if (conflicts.length > 0) setConflict({ parts: conflicts, keep });');
    expect(map).toContain('visible={conflict !== null}');
  });

  it('map editor gates on isAdmin or manage and shows No access on 403', () => {
    expect(map).toContain('const allowed = isAdmin || manage;');
    expect(map).toContain('if (!allowed) {');
    expect(map).toContain('err.status === 403');
    expect(map).toContain('title="No access"');
  });

  it('map editor hides the admin-only site-plan upload for organizers', () => {
    expect(map).toMatch(/\{manage \? null : \(\s*<SitePlanSection/);
  });

  it('organizer stage heading and the typed-coordinate fields stay', () => {
    const stages = read('components/admin/festival-map/StageLocationsSection.tsx');
    expect(stages).toContain("'Drop a pin where each stage is'");
    expect(stages).toContain("'Stage locations'");
    expect(stages).toContain('applyStageText');
    expect(map).toContain('organizer={manage}');
  });

  it('preview reads scope and fetches through it', () => {
    const src = read('app/admin/festival-preview.tsx');
    expect(src).toContain("scopeParam === 'manage' ? 'manage' : 'admin'");
    expect(src).toContain('fetchFestivalPreview(id, scope)');
    expect(src).toContain("useAuthStore((s) => s.isAdmin) || scope === 'manage'");
    expect(src).not.toContain('!isAdmin');
  });
});
