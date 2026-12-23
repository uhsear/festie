import { describe, it, expect } from 'vitest';
import { read } from './read-source';

describe('admin festival design sweep r3', () => {
  it('publish-requests releases and discards held alerts behind a confirm and refreshes', () => {
    const src = read('app/admin/publish-requests.tsx');
    expect(src).toContain("setConfirm({ kind: 'release', held: h })");
    expect(src).toContain("setConfirm({ kind: 'discard', held: h })");
    expect(src).toContain('releaseHeldAlerts(confirm.held.festivalId)');
    expect(src).toContain('discardHeldAlerts(confirm.held.festivalId)');
    expect(src).toContain('Recent organizer edits on live festivals');
    expect(src).toContain('<RefreshControl');
  });

  it('publish-requests approves as a review and reloads the queue after a failure', () => {
    const src = read('app/admin/publish-requests.tsx');
    expect(src).toContain("publishFestival(confirm.request.festivalId, 'admin', { review: true })");
    expect(src).toMatch(/setBanner\(\{ text: mapErrorToUserMessage\(err, fail\), error: true \}\);[^}]*\n\s*void load\(\);\s*\} finally/);
  });

  it('festival preview refreshes and says when there are no days', () => {
    const src = read('app/admin/festival-preview.tsx');
    expect(src).toContain('<RefreshControl');
    expect(src).toContain("'No days yet.'");
  });

  it('day and set buttons name the day or set', () => {
    const src = read('components/admin/festival-edit/FestivalDaysSection.tsx');
    expect(src).toContain("`${isExpanded ? 'Collapse' : 'Expand'} ${dayName}${dayChanged > 0 ? `, ${dayChanged} changed` : ''}`");
    expect(src).toContain('Remove artist set ${day.sets.indexOf(s) + 1}');
  });

  it('required fields show inline errors', () => {
    const src = read('components/admin/festival-edit/FestivalFieldsSection.tsx');
    expect(src).toContain('error={requiredErrors.location}');
    expect(src).toContain('requiredErrors.timeZone');
  });
});
