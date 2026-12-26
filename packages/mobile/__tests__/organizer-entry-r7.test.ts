import { describe, it, expect } from 'vitest';
import { read } from './read-source';

// Source-level guards (mobile tests run without an RN renderer). R4-291: organizer entry and home on mobile.
describe('organizer entry on mobile (R4-291)', () => {
  const account = read('app/settings/[section].tsx');
  const manage = read('app/manage/index.tsx');

  it('Account opens the manage screen in the app, not a browser, and hides it when organizer tools are paused', () => {
    expect(account).toContain("go('/manage')");
    expect(account).not.toContain('WEB_MANAGE_URL');
    expect(account).not.toContain('Open festie.us/manage in a browser');
    expect(account).toMatch(/user\?\.organizations\?\.length && user\.organizerPlatform !== false/);
  });

  it('the screen mirrors the web states', () => {
    expect(manage).toContain('fetchManageMe');
    expect(manage).toContain('fetchManageFestivals');
    expect(manage).toContain('organizerPlatform === false');
    expect(manage).toContain('useResendVerification');
    expect(manage).toContain('COPY.noOrganization');
    expect(manage).toContain('onPress: () => void loadMe()');
    expect(manage).toContain('onPress: () => void loadFestivals()');
    expect(manage).toContain('organizations.length > 1');
    expect(manage).toContain('f.organizationId === current?.id');
  });

  it('each row shows the dates and status, and routes Edit, Announcements and New festival in manage scope', () => {
    expect(manage).toContain('organizerFestivalDates(festival)');
    expect(manage).toContain('organizerFestivalStatus(festival)');
    expect(manage).toContain("pathname: '/admin/festival-edit', params: { id: festival.id, scope: 'manage', orgId: current.id }");
    expect(manage).toContain("pathname: '/admin/festival-announcements'");
    expect(manage).toContain("scope: 'manage', name: festival.name, pushAllowed");
    expect(manage).toContain("pathname: '/admin/festival-edit', params: { scope: 'manage', orgId: current.id }");
    expect(manage).toContain('canEditOrgFestival(current.role) && current.status');
  });

  it('offers New festival to an owner only, like the server and the web', () => {
    expect(manage).toContain('const canCreate = canEdit && isOrgOwner(current.role);');
    expect(manage).toMatch(/\{canCreate \? \(\s*<Button label=\{COPY\.newFestival\}/);
    expect(manage).toContain('canCreate ? COPY.noFestivalsCanCreate : COPY.noFestivals');
  });

  it('says that the festivals were deleted before it says there are none yet', () => {
    expect(manage).toMatch(/describeDeletedFestivals\(festivals\.filter\(\(f\) => f\.organizationId === current\.id\)\) \?\?\s*\(canCreate/);
  });

  it.each(['festival-edit', 'festival-map', 'lineup-import'])('%s names a deleted festival instead of a missing access', (file) => {
    const source = read(`app/admin/${file}.tsx`);
    expect(source).toMatch(/fetchDeletedNotice\([^)]*\)/);
    expect(source).toMatch(/title=\{deletedNotice\??\.title/);
    expect(source).toMatch(/message=\{deletedNotice\??\.message/);
  });

  it('says View, not Edit, to a viewer and in a paused organization', () => {
    expect(manage).toContain("const canEdit = !!current && canEditOrgFestival(current.role) && current.status !== 'suspended';");
    expect(manage).toContain('label={canEdit ? COPY.edit : COPY.view}');
    expect(manage).toContain('accessibilityLabel={canEdit ? COPY.editA11y(festival.name) : COPY.viewA11y(festival.name)}');
  });

  it('shares the public link only for a live festival, and no longer has an Open on the web card', () => {
    expect(manage).toContain("status.state === 'live' ? organizerPublicLink(festival.slug) : null");
    expect(manage).toContain('Share.share(');
    expect(manage).not.toContain('Linking');
    expect(manage).not.toContain('WEB_MANAGE_URL');
  });
});
