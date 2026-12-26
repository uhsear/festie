import { describe, it, expect, vi, beforeEach } from 'vitest';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
vi.mock('./api', () => ({ api }));

import {
  addManageMember,
  createManageArtist,
  fetchManageArtistSuggestions,
  searchManageArtists,
  updateManageArtist,
  canEditOrgFestival,
  changeManageMemberRole,
  clearEditBackup,
  describeAlertConfirm,
  describeEngagementCount,
  describeUpload,
  fetchManageActivity,
  fetchManageEngagement,
  editBackupKey,
  fetchManageOrganization,
  loadEditBackup,
  removeManageInvitation,
  removeManageMember,
  saveEditBackup,
  updateManageOrganization,
  createManageFestival,
  describeStaleSave,
  organizerFestivalDates,
  fetchDeletedNotice,
  fetchManageFestivals,
  fetchManageMe,
  isOrgOwner,
  isWebAddress,
  organizerFestivalStatus,
  organizerPublicLink,
  profileErrors,
  profileFormFrom,
  profilePatch,
  rankEngagementSets,
  submitForReview,
  withdrawReview,
} from './organizer';

beforeEach(() => vi.clearAllMocks());

describe('organizer API paths', () => {
  it('reads /manage and never an admin path', async () => {
    await fetchManageMe();
    await fetchManageFestivals();
    expect(api.get).toHaveBeenNthCalledWith(1, '/manage/me');
    expect(api.get).toHaveBeenNthCalledWith(2, '/manage/festivals');
  });

  it('creates, submits and withdraws through /manage with the id encoded', async () => {
    await createManageFestival({ name: 'Fest', organizationId: 'org-a' });
    await submitForReview('a b/1');
    await withdrawReview('a b/1');
    expect(api.post).toHaveBeenNthCalledWith(1, '/manage/festivals', { name: 'Fest', organizationId: 'org-a' });
    expect(api.post).toHaveBeenNthCalledWith(2, '/manage/festivals/a%20b%2F1/publish-request');
    expect(api.delete).toHaveBeenCalledWith('/manage/festivals/a%20b%2F1/publish-request');
  });
});

describe('fetchDeletedNotice', () => {
  it('names the refused festival only when the list says it was deleted', async () => {
    for (const [id, title] of [['f1', 'Gone Fest was deleted'], ['f2', undefined], ['f3', undefined]] as const) {
      api.get.mockResolvedValueOnce([{ id: 'f1', name: 'Gone Fest', deleted: true }, { id: 'f2', name: 'Here Fest', deleted: false }]);
      expect((await fetchDeletedNotice(id))?.title).toBe(title);
    }
  });

  it('is null when the list cannot be read, so the screen keeps its plain refusal', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    api.get.mockRejectedValueOnce(new Error('offline'));
    expect(await fetchDeletedNotice('f1')).toBeNull();
    warn.mockRestore();
  });
});

describe('organizerFestivalStatus', () => {
  it('is a draft with no request and no note', () => {
    expect(organizerFestivalStatus({})).toEqual({
      state: 'draft',
      chip: 'Draft',
      text: 'Only your team and Festie can see it.',
    });
  });

  it('waits for review while a request is open, even with an old note', () => {
    const s = organizerFestivalStatus({ publishRequestedAt: '2026-11-02T12:00:00.000Z', publishReviewNote: 'old' });
    expect(s.state).toBe('review');
    expect(s.chip).toBe('Waiting for review');
    expect(s.text).toMatch(/^Waiting for review\. Sent /);
  });

  it('shows the decline note when the request was cleared', () => {
    expect(organizerFestivalStatus({ publishReviewNote: 'Add the map.' })).toEqual({
      state: 'changes',
      chip: 'Changes requested',
      text: 'Festie asked for changes: Add the map.',
    });
  });

  it('is live once published, and names the public address', () => {
    const s = organizerFestivalStatus({ published: true, slug: 'fest-2026', publishReviewNote: 'old' }, 'https://festie.us');
    expect(s).toEqual({ state: 'live', when: 'upcoming', chip: 'Published', text: 'Published. Public page: festie.us/f/fest-2026' });
    expect(organizerFestivalStatus({ publishedAt: '2026-11-03T00:00:00.000Z' }).text).toBe('Published.');
  });

  it('says whether a published festival is ahead, on now or over, and stays live for the gates', () => {
    // Over New Year, in the zone of the festival: its last night ends at 06:00 on Jan 2 in New York.
    const f = { published: true, slug: 's', startDate: '2026-12-31', endDate: '2027-01-01', timeZone: 'America/New_York' };
    const at = (iso: string) => organizerFestivalStatus(f, 'https://festie.us', new Date(iso));
    expect(at('2026-12-31T04:59:00Z')).toMatchObject({ state: 'live', when: 'upcoming', chip: 'Published' });
    expect(at('2026-12-31T05:00:00Z')).toEqual({
      state: 'live',
      when: 'ongoing',
      chip: 'Happening now',
      text: 'Published, happening now. Public page: festie.us/f/s',
    });
    expect(at('2027-01-02T10:59:00Z').when).toBe('ongoing');
    expect(at('2027-01-02T11:00:00Z')).toEqual({ state: 'live', when: 'past', chip: 'Finished', text: 'Finished. Public page: festie.us/f/s' });
  });

  it('reads a one-day festival, and one without dates or from an older server as upcoming', () => {
    const day = { published: true, startDate: '2027-03-06', endDate: '2027-03-06', timeZone: 'UTC' };
    expect(organizerFestivalStatus(day, undefined, new Date('2027-03-06T12:00:00Z')).chip).toBe('Happening now');
    expect(organizerFestivalStatus(day, undefined, new Date('2027-03-08T12:00:00Z')).chip).toBe('Finished');
    expect(organizerFestivalStatus({ published: true, startDate: null, endDate: null }).when).toBe('upcoming');
    expect(organizerFestivalStatus({ published: true }).when).toBe('upcoming');
  });

  it('gives an unpublished festival no place in time, whatever its dates', () => {
    const past = { startDate: '2020-01-01', endDate: '2020-01-02' };
    expect(organizerFestivalStatus(past)).toMatchObject({ state: 'draft', chip: 'Draft' });
    expect(organizerFestivalStatus(past)).not.toHaveProperty('when');
  });
});

describe('organizerPublicLink', () => {
  it('builds the page link from the slug and returns null without one', () => {
    expect(organizerPublicLink('fest-2026', 'https://festie.us')).toBe('https://festie.us/f/fest-2026');
    expect(organizerPublicLink(null)).toBeNull();
  });
});

describe('organizerFestivalDates', () => {
  it('formats the range, and says so when no day is dated', () => {
    expect(organizerFestivalDates({ startDate: '2026-05-01', endDate: '2026-05-02' })).toBe('May 1–2, 2026');
    expect(organizerFestivalDates({ startDate: '2027-03-06', endDate: '2027-03-06' })).toBe('Mar 6, 2027');
    expect(organizerFestivalDates({ startDate: null, endDate: null })).toBe('Dates not set');
    expect(organizerFestivalDates({})).toBe('Dates not set');
  });
});

describe('describeStaleSave', () => {
  it('names the first editor and the time', () => {
    const text = describeStaleSave({ updatedBy: 'Sam at Venue A', updatedAt: '2026-11-02T15:30:00.000Z' });
    expect(text).toMatch(/^Sam at Venue A saved this festival at /);
    expect(text).toMatch(/Your changes are still in the form\.$/);
  });

  it('falls back to Someone when the server sent no details', () => {
    expect(describeStaleSave(undefined)).toBe(
      'Someone saved this festival. Your changes are still in the form.',
    );
  });
});

describe('role helpers', () => {
  it('lets owners and editors edit, and only owners do owner actions', () => {
    expect(isOrgOwner('owner')).toBe(true);
    expect(isOrgOwner('editor')).toBe(false);
    expect(canEditOrgFestival('editor')).toBe(true);
    expect(canEditOrgFestival('viewer')).toBe(false);
    expect(canEditOrgFestival(null)).toBe(false);
    expect(isOrgOwner('admin')).toBe(true);
    expect(canEditOrgFestival('admin')).toBe(true);
  });
});

describe('organization API paths', () => {
  it('reads and writes the organization, its members and its invitations under /manage with ids encoded', async () => {
    await fetchManageOrganization('org a');
    await updateManageOrganization('org a', { displayName: null });
    await addManageMember('org a', { email: 'a@b.example', role: 'editor' });
    await changeManageMemberRole('org a', 'u/1', 'viewer');
    await removeManageMember('org a', 'u/1');
    await removeManageInvitation('org a', 'a+b@c.example');
    expect(api.get).toHaveBeenCalledWith('/manage/organizations/org%20a');
    expect(api.put).toHaveBeenNthCalledWith(1, '/manage/organizations/org%20a', { displayName: null });
    expect(api.post).toHaveBeenCalledWith('/manage/organizations/org%20a/members', { email: 'a@b.example', role: 'editor' });
    expect(api.put).toHaveBeenNthCalledWith(2, '/manage/organizations/org%20a/members/u%2F1', { role: 'viewer' });
    expect(api.delete).toHaveBeenNthCalledWith(1, '/manage/organizations/org%20a/members/u%2F1');
    expect(api.delete).toHaveBeenNthCalledWith(2, '/manage/organizations/org%20a/pending-members/a%2Bb%40c.example');
  });
});

describe('describeUpload', () => {
  it('shows megabytes used against the cap', () => {
    expect(describeUpload({ usedBytes: 0, capBytes: 200 * 1024 * 1024 })).toBe('0 MB of 200 MB used for site-plan images.');
    expect(describeUpload({ usedBytes: 12.34 * 1024 * 1024, capBytes: 200 * 1024 * 1024 })).toBe('12.3 MB of 200 MB used for site-plan images.');
  });
});

describe('edit backup (two editors at once)', () => {
  const memory = () => {
    const data = new Map<string, string>();
    return {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
    };
  };

  it('keeps the form per festival, returns it after a reload and clears it', () => {
    const storage = memory();
    expect(saveEditBackup(storage, 'u1', 'f1', { name: 'Mine' }, new Date('2026-11-20T10:00:00Z'))).toBe(true);
    expect(loadEditBackup(storage, 'u1', 'f2')).toBeNull();
    expect(loadEditBackup(storage, 'u1', 'f1')).toEqual({ savedAt: '2026-11-20T10:00:00.000Z', form: { name: 'Mine' } });
    saveEditBackup(storage, 'u1', 'f1', { name: 'Mine' }, new Date('2026-11-20T10:00:00Z'), { name: 'Loaded' });
    expect(loadEditBackup(storage, 'u1', 'f1')?.base).toEqual({ name: 'Loaded' });
    clearEditBackup(storage, 'u1', 'f1');
    expect(loadEditBackup(storage, 'u1', 'f1')).toBeNull();
  });

  it('never gives one account the edits of another', () => {
    const storage = memory();
    saveEditBackup(storage, 'user-a', 'f1', { name: 'Mine' });
    expect(loadEditBackup(storage, 'user-b', 'f1')).toBeNull();
    clearEditBackup(storage, 'user-b', 'f1');
    expect(loadEditBackup(storage, 'user-a', 'f1')?.form).toEqual({ name: 'Mine' });
  });

  it('survives blocked or full storage and a damaged entry', () => {
    const blocked = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('full');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    expect(saveEditBackup(blocked, 'u1', 'f1', {})).toBe(false);
    expect(loadEditBackup(blocked, 'u1', 'f1')).toBeNull();
    expect(() => clearEditBackup(blocked, 'u1', 'f1')).not.toThrow();
    const storage = memory();
    storage.setItem(editBackupKey('u1', 'f1'), '{not json');
    expect(loadEditBackup(storage, 'u1', 'f1')).toBeNull();
    storage.setItem(editBackupKey('u1', 'f1'), JSON.stringify({ savedAt: 'x', form: 'text' }));
    expect(loadEditBackup(storage, 'u1', 'f1')).toBeNull();
  });
});

describe('the trust tier calls and wording', () => {
  it('reads the organization activity, with a cursor when there is one', async () => {
    api.get.mockResolvedValue([]);
    await fetchManageActivity('org a');
    expect(api.get).toHaveBeenCalledWith('/manage/organizations/org%20a/audit');
    await fetchManageActivity('org-a', 'c1|x');
    expect(api.get).toHaveBeenCalledWith('/manage/organizations/org-a/audit?cursor=c1%7Cx');
  });

  it('reads the interest counts of one festival', async () => {
    api.get.mockResolvedValue({ available: false, minJoined: 20, minCount: 5, sets: {} });
    await fetchManageEngagement('f 1');
    expect(api.get).toHaveBeenCalledWith('/manage/festivals/f%201/engagement');
  });

  it('writes a hidden count as "fewer than 5" and a shown one as the number', () => {
    expect(describeEngagementCount(null)).toBe('fewer than 5');
    expect(describeEngagementCount(null, 10)).toBe('fewer than 10');
    expect(describeEngagementCount(0)).toBe('0');
    expect(describeEngagementCount(12)).toBe('12');
  });

  it('words the confirm for one person and for many, and says when the hour is used up', () => {
    expect(describeAlertConfirm(1)).toBe('This save tells 1 person that a set they picked moved or was removed.');
    expect(describeAlertConfirm(40, 2)).toBe('This save tells 40 people that a set they picked moved or was removed.');
    expect(describeAlertConfirm(40, 0)).toContain('used its alerts for this hour');
    expect(describeAlertConfirm(undefined)).toBe('This save tells a small group of people that a set they picked moved or was removed.');
  });
});

describe('organization profile form', () => {
  const form = { name: ' Venue A ', displayName: '', contactEmail: ' a@b.example ', website: 'https://v.example' };
  const none = { name: '', displayName: '', contactEmail: '', website: '' };

  it('fills the form from the organization, with an empty field for null', () => {
    expect(profileFormFrom({ name: 'Venue A', displayName: null, contactEmail: null, website: 'https://v.example' })).toEqual({
      name: 'Venue A',
      displayName: '',
      contactEmail: '',
      website: 'https://v.example',
    });
  });

  it('accepts a good form, and optional fields left empty', () => {
    expect(profileErrors(form, false)).toEqual(none);
    expect(profileErrors({ ...none, name: 'Venue A' }, false)).toEqual(none);
  });

  it('names each bad field, and skips a locked name', () => {
    const bad = { name: 'V', displayName: 'x', contactEmail: 'nope', website: 'v.example' };
    expect(profileErrors(bad, false)).toEqual({
      name: 'Enter a name with at least 2 characters.',
      displayName: 'Use at least 2 characters, or leave it empty.',
      contactEmail: 'Enter an email address like name@example.com.',
      website: 'Enter a full web address starting with https://.',
    });
    expect(profileErrors(bad, true).name).toBe('');
  });

  it.each(['http://v.example', 'https://', 'https:v.example', 'https://a b', 'javascript:alert(1)'])('refuses the website %s, like the server', (website) => {
    expect(profileErrors({ ...form, website }, false).website).not.toBe('');
  });

  it.each(['a@b', 'a@b..c', 'a@.b', 'a b@c.d'])('refuses the email %s, like the server', (contactEmail) => {
    expect(profileErrors({ ...form, contactEmail }, false).contactEmail).not.toBe('');
  });

  it('saves trimmed text, null for a cleared field, and never a locked name', () => {
    expect(profilePatch(form, false)).toEqual({ name: 'Venue A', displayName: null, contactEmail: 'a@b.example', website: 'https://v.example' });
    expect(profilePatch(form, true)).not.toHaveProperty('name');
  });
});

describe('rankEngagementSets', () => {
  const count = (picks: number | null, reminders: number | null = null) => ({ picks, reminders });
  const stages = [{ id: 'st1', name: 'Main' }, { id: 'st2', name: 'Forest' }];

  it('tells one artist on two stages apart, and falls back to the date without a day label', () => {
    const days = [
      { label: 'Sat', sets: [{ id: 's1', artist: 'DJ', stageId: 'st1', startTime: '21:00' }, { id: 's2', artist: 'DJ', stageId: 'st2', startTime: '21:00' }] },
      { date: '2026-07-05', sets: [{ id: 's3', artist: '', stageId: null, startTime: null }] },
    ];
    expect(rankEngagementSets({ s1: count(9), s2: count(8), s3: count(7) }, days, stages).map((r) => [r.title, r.detail])).toEqual([
      ['DJ', 'Sat · Main · 9:00 PM'],
      ['DJ', 'Sat · Forest · 9:00 PM'],
      ['Unnamed set', 'Jul 5, 2026'],
    ]);
  });

  it('sorts by picks, reminders, title and id, with hidden counts late and removed sets last', () => {
    const days = [{ sets: [{ id: 'z', artist: 'Same' }, { id: 'a', artist: 'Same' }, { id: 'b', artist: 'Alpha' }, { id: 'c', artist: 'Loud' }, { id: 'h', artist: 'Hidden' }, { artist: 'No id' }] }];
    const rows = rankEngagementSets({ gone: count(99, 99), h: count(null), z: count(8, 5), a: count(8, 5), b: count(8, 5), c: count(8, 6) }, days);
    expect(rows.map((r) => r.id)).toEqual(['c', 'b', 'a', 'z', 'h', 'gone']);
    expect(rows.at(-1)).toEqual({ id: 'gone', picks: 99, reminders: 99, title: 'Removed set', detail: '' });
  });
});

describe('isWebAddress', () => {
  it('takes a full http or https address only', () => {
    expect(isWebAddress('https://x.example/a')).toBe(true);
    expect(isWebAddress('http://x.example')).toBe(true);
    for (const bad of ['https://', 'https://a b', 'x.example', 'javascript:alert(1)', 'ftp://x.example', '']) expect(isWebAddress(bad)).toBe(false);
  });
});

describe('organizer artist API paths', () => {
  it('calls /manage/artists with the query, the organization and encoded ids', async () => {
    api.get.mockResolvedValue({ artists: [], suggestions: [] });
    api.post.mockResolvedValue({ artist: { id: 'a1' } });
    await searchManageArtists('a b', 5);
    await searchManageArtists('');
    await createManageArtist({ name: 'Avello' }, 'org-a');
    await updateManageArtist('a/1', '2026-12-01T00:00:00.000Z', { addLink: 'https://x.example' }, 'org-a');
    await fetchManageArtistSuggestions();
    expect(api.get).toHaveBeenCalledWith('/manage/artists?q=a+b&limit=5');
    expect(api.get).toHaveBeenCalledWith('/manage/artists');
    expect(api.post).toHaveBeenCalledWith('/manage/artists', { name: 'Avello', organizationId: 'org-a' });
    expect(api.patch).toHaveBeenCalledWith('/manage/artists/a%2F1', {
      expectedUpdatedAt: '2026-12-01T00:00:00.000Z',
      changes: { addLink: 'https://x.example' },
      organizationId: 'org-a',
    });
    expect(api.get).toHaveBeenCalledWith('/manage/artists/suggestions');
  });
});
