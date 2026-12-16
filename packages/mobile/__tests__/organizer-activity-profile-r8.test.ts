import { describe, it, expect } from 'vitest';
import { read } from './read-source';
import { MANAGE_ACTIVITY_COPY, MANAGE_PROFILE_COPY } from '@festie/shared/constants/manageActivityCopy';
import { RETRY_LABEL } from '@festie/shared/constants/retryCopy';

// Source-level guards (mobile tests run without an RN renderer). R4-291: organizer Activity and profile on mobile.
describe('organizer activity screen (R4-291)', () => {
  const src = read('app/manage/activity.tsx');

  it('is owner-only, and a non-owner sees No access without a fetch', () => {
    expect(src).toContain("const isOwner = role === 'owner'");
    expect(src).toContain('if (isOwner) void load()');
    expect(src).toContain('COPY.noAccess.title');
  });

  it('pages by cursor from the last row and keeps the load, error and empty states', () => {
    expect(src).toContain('fetchManageActivity(orgId, cursorAfter(last))');
    expect(src).toContain('`${new Date(entry.createdAt).toISOString()}|${entry.id}`');
    expect(src).toContain('setMore(page.length >= PAGE_SIZE)');
    for (const part of ['LoadingState', 'LoadErrorState', 'EmptyState', 'COPY.loadMore']) expect(src).toContain(part);
  });

  it('uses the shared retry label', () => {
    expect(MANAGE_ACTIVITY_COPY.retry).toBe(RETRY_LABEL);
    expect(MANAGE_PROFILE_COPY.retry).toBe(RETRY_LABEL);
  });
});

describe('organizer profile screen (R4-291)', () => {
  const src = read('app/manage/profile.tsx');

  it('loads and saves through the shared service with the web validation', () => {
    expect(src).toContain('fetchManageOrganization(orgId)');
    expect(src).toContain('updateManageOrganization(organization.id');
    expect(src).toContain("organization.role === 'owner' && organization.status !== 'suspended'");
    expect(src).toContain('...(nameLocked ? {} : { name: name.trim() })');
    expect(src).toContain('/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/');
    expect(src).toContain('/^https?:$/');
  });

  it('guards unsaved edits and adds no native module', () => {
    expect(src).toContain('useUnsavedGuard(dirty)');
    expect(src).toContain('{leaveDialog}');
    expect(src).not.toContain('expo-image-picker');
  });
});
