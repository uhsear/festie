import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ORGANIZER_COPY } from '@festie/shared/constants/organizerCopy';
import { describeEngagementCount, organizerFestivalStatus, rankEngagementSets } from '@festie/shared/services/organizer';
import { qrPosterLayout } from '@festie/shared/utils/qrPoster';

const read = (rel: string) => readFileSync(join(__dirname, '..', rel), 'utf8');
const home = read('app/manage/index.tsx');
const interest = read('app/manage/interest.tsx');
const qr = read('components/manage/FestivalLinkQRSheet.tsx');

describe('organizer home R8: announcements gate', () => {
  it('matches the web announcementsOpen: owner, live, active org, with pushAllowed from verified', () => {
    expect(home).toContain("const announcementsOpen = owner && status.state === 'live' && current.status === 'active'");
    expect(home).toContain("pushAllowed: current.verified ? '1' : '0'");
  });
  it('a draft is not live, so the gate stays closed for it', () => {
    expect(organizerFestivalStatus({ published: false, deleted: false, publishRequestedAt: null, publishReviewNote: null } as never).state).not.toBe('live');
  });
});

describe('organizer home R8: QR code', () => {
  it('opens the sheet only for a live public link', () => {
    expect(home).toContain('COPY.qrA11y(festival.name)');
    expect(home).toContain('setQr({ name: festival.name, link })');
    expect(home).toMatch(/\{link \? \(\s*<Button[^>]*\n?[^>]*accessibilityLabel=\{COPY\.qrA11y/);
  });
  it('the sheet draws the link and shares it through nativeSharePayload', () => {
    expect(qr).toContain('<QRCode value={link}');
    expect(qr).toContain('nativeSharePayload(COPY.shareText(name), link');
  });
  it('names the control for a screen reader', () => {
    expect(ORGANIZER_COPY.qrA11y('Foo')).toBe('Show QR code for Foo');
  });
  it.each(['InviteQRSheet', 'PlanQRShare', 'manage/FestivalLinkQRSheet'])('%s gives the code a 4 module quiet zone', (name) => {
    expect(read(`components/${name}.tsx`)).toMatch(/quietZone=\{qrQuietZone\((\w+), size\)\}/);
    expect(read('components/manage/FestivalLinkPoster.tsx')).toContain("(4 * size) / (genMatrix(value, 'M')");
  });
  it('saves a poster that shows the address as text, drawn only while saving', () => {
    const poster = read('components/manage/FestivalLinkPoster.tsx');
    expect(poster).toContain('const p = qrPosterLayout(name, link, dates);');
    expect(poster).toContain('<ScheduleImagePoster model={p}>');
    expect(qrPosterLayout('Foo', 'https://festie.us/f/foo', null).texts.map((t) => t.t)).toContain('festie.us/f/foo');
    expect(qr).toContain('{saving ? (');
    expect(qr).toContain('COPY.posterSave');
  });
});

describe('organizer home R8: interest', () => {
  it('shows for a verified owner of a live festival and routes to the interest screen', () => {
    expect(home).toContain('const interestOpen = owner && current.verified && status.state ===');
    expect(home).toContain("pathname: '/manage/interest', params: { id: festival.id, name: festival.name }");
  });
  it('the screen ports the web ManageInterest pieces', () => {
    for (const piece of ['fetchManageEngagement', 'describeEngagementCount', 'rankEngagementSets', 'LoadingState', 'LoadErrorState', 'RETRY_LABEL', 'EmptyState']) {
      expect(interest).toContain(piece);
    }
  });
  it('names each set by its day or date, stage and clock time', () => {
    const sets = { s1: { picks: 9, reminders: 5 }, s2: { picks: 8, reminders: 5 } };
    const days = [{ date: '2026-07-04', sets: [{ id: 's1', artist: 'DJ', stageId: 'st1', startTime: '21:00' }, { id: 's2', artist: 'DJ', stageId: 'st2', startTime: '21:00' }] }];
    const stages = [{ id: 'st1', name: 'Main' }, { id: 'st2', name: 'Forest' }];
    expect(rankEngagementSets(sets, days, stages).map((row) => row.detail)).toEqual(['Jul 4, 2026 · Main · 9:00 PM', 'Jul 4, 2026 · Forest · 9:00 PM']);
  });
  it('hides counts under the floor', () => {
    expect(describeEngagementCount(null, 5)).toBe('fewer than 5');
    expect(describeEngagementCount(12, 5)).toBe('12');
  });
  it('explains the privacy floor', () => {
    expect(ORGANIZER_COPY.interestScreen.unavailable(20)).toContain('20 people');
  });
});

describe('organizer home R8: delete draft', () => {
  it('shows for an owner of an unsuspended org and an unpublished festival', () => {
    expect(home).toContain("const canDelete = owner && current.status !== 'suspended' && !festival.published");
    expect(home).toContain('COPY.deleteDraftA11y(festival.name)');
  });
  it('confirms with the impact text, re-auths, deletes in manage scope and reloads', () => {
    expect(home).toContain("describeDeleteImpact(await fetchDeleteImpact(festival.id, 'manage'), 'manage')");
    expect(home).toContain("deleteAdminFestival(id, 'manage')");
    expect(home).toContain('withReauth(');
    expect(home).toContain('askReauthPassword');
    expect(home).toContain('{reauthDialog}');
    expect(home).toMatch(/deleteAdminFestival\(id, 'manage'\)[\s\S]*await loadFestivals\(\)/);
  });
  it('no longer has the Open on the web card', () => {
    expect(home).not.toMatch(/openOn[W]eb|open[W]eb/);
    expect(ORGANIZER_COPY).not.toHaveProperty('openOn' + 'Web');
  });
  it('names the control for a screen reader', () => {
    expect(ORGANIZER_COPY.deleteDraftA11y('Foo')).toBe('Delete draft Foo');
  });
  it('scrolls to a failed delete and speaks it, because the card can be far below the note', () => {
    expect(home).toContain('const scrollRef = useNoticeScroll<ScrollViewInstance>(deleteNote);');
    expect(home).toMatch(/<ScrollView\s+ref=\{scrollRef\}/);
    expect(home.match(/setDeleteNote\(\{ text: mapErrorToUserMessage\(error, COPY\.deleteFailed\), error: true \}\)/g)).toHaveLength(2);
    expect(home).toContain('accessibilityRole="alert" accessibilityLiveRegion="polite"');
  });
});

describe('organizer home: organization switcher', () => {
  it('marks the selected organization with the FilterChip look and the tab state', () => {
    expect(home).toMatch(/<FilterChip[^/]*active=\{org\.id === current\?\.id\}[^/]*accessibilityRole=\{TAB_ROLE\}[^/]*accessibilityState=\{\{ selected: org\.id === current\?\.id \}\}/);
    expect(home).not.toContain('buttonActive');
  });
});

describe('organizer home: section links and search', () => {
  it('links Team, Artists and Organization profile with the current orgId', () => {
    expect(home).toContain("router.push({ pathname: '/manage/team', params: { orgId: current.id } })");
    expect(home).toContain("router.push({ pathname: '/manage/artists', params: { orgId: current.id } })");
    expect(home).toContain("router.push({ pathname: '/manage/profile', params: { orgId: current.id } })");
  });
  it('shows Activity only to an owner, passing the role', () => {
    expect(home).toMatch(/current\.role === 'owner' \? \(\s*<Button[\s\S]*?\/manage\/activity', params: \{ orgId: current\.id, role: current\.role \}/);
  });
  it('shows a raw search field above 8 festivals like web, capped at 100 characters', () => {
    expect(home).toContain('const SEARCH_FROM = 8');
    expect(home).toContain('mine.length > SEARCH_FROM');
    expect(home).toContain('filterFestivals(mine, query)');
    expect(home).toContain('maxLength={100}');
    expect(home).toContain('accessibilityLabel={COPY.searchFestivals}');
    expect(ORGANIZER_COPY.searchFestivals).toBe('Search festivals');
  });
});
