import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const src = readFileSync(join(__dirname, '..', 'app/admin/festival-announcements.tsx'), 'utf8');

describe('mobile announcements screen', () => {
  it('uses the shared api, copy and rules, scoped from route params', () => {
    expect(src).toContain('announcementsApi.adminList(festivalId, scope)');
    expect(src).toContain('announcementsApi.create(');
    expect(src).toContain('announcementsApi.cancel(festivalId, a.id, scope)');
    expect(src).toContain("p.scope === 'manage' ? 'manage' : 'admin'");
    expect(src).toContain('ANNOUNCEMENT_COPY');
    expect(src).toContain('announcementBlockReason');
    expect(src).toContain('announcementNeedsConfirm');
  });
  it('confirms before send and before taking a banner down', () => {
    expect(src).toContain('COPY.confirmSend.title');
    expect(src).toContain('COPY.confirmTakeDown.title');
    expect(src).toContain('destructive');
  });
  it('sends organizers as info only and hides importance for them', () => {
    expect(src).toContain("severity: organizer ? 'info' : severity");
    expect(src).toContain('{!organizer ? (');
  });
  it('hides both cancel buttons from an organizer on a row Festie sent', () => {
    expect(src).toContain('announcementCanCancel(a, organizer)');
    expect(src).toContain("{canCancel && status === 'scheduled' ? (");
    expect(src).toContain('{canCancel && announcementCanTakeDown(a, loadedAt) ? (');
  });
  it('shows a no-access state on 403, and uses house components', () => {
    expect(src).toContain('loadError.status === 403');
    expect(src).toContain('COPY.noAccess.title');
    expect(src).toContain('LoadErrorState');
    expect(src).not.toContain('TouchableOpacity');
  });
});
