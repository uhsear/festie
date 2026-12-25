import { describe, it, expect, vi } from 'vitest';

vi.mock('./api', () => ({ api: {}, ApiClientError: class extends Error {} }));

import {
  artistDraftChanges,
  artistDraftHasChanges,
  artistDraftOn,
  buildMergePick,
  differingMergeFields,
  dropArtistDraft,
  emptyArtistDraft,
  hasArtistEdits,
  keepNewerArtists,
  rebaseArtistDraft,
  replaceArtistRow,
  settleArtistDraft,
} from './adminArtists';
import type { AdminArtist, AdminArtistRow } from './adminArtists';

const artist = (over: Partial<AdminArtist> = {}): AdminArtist => ({
  id: 'a1',
  name: 'Avello',
  label: '',
  links: {},
  photo: null,
  genres: [],
  spotifyId: null,
  updatedAt: '2026-01-01T00:00:00Z',
  ...over,
});

describe('artist draft', () => {
  it('has no changes until a field differs', () => {
    const a = artist({ label: 'NL' });
    expect(artistDraftHasChanges(a, emptyArtistDraft(a))).toBe(false);
    expect(artistDraftChanges(a, { ...emptyArtistDraft(a), name: '  Avello 2 ', addLink: ' https://x.test ', removed: ['spotify'], label: '' })).toEqual({
      name: 'Avello 2',
      addLink: 'https://x.test',
      removeLinks: ['spotify'],
      label: '',
    });
  });
});

describe('rebaseArtistDraft', () => {
  const before = artist();
  const fresh = artist({ name: 'Avello!', label: 'NL', updatedAt: '2026-01-02T00:00:00Z' });

  it('takes the fresh value of an untouched field and keeps a typed one', () => {
    const draft = rebaseArtistDraft({ name: 'AVELLO', label: ' ', addLink: 'https://x.test' }, before, fresh);
    expect(draft).toEqual({ name: 'AVELLO', label: 'NL', addLink: 'https://x.test' });
    expect(artistDraftChanges(fresh, { ...draft, removed: [] })).toEqual({ name: 'AVELLO', addLink: 'https://x.test' });
  });

  it('keeps a note the draft cleared on purpose', () => {
    expect(rebaseArtistDraft({ name: 'Avello', label: '' }, artist({ label: 'DE' }), fresh)).toEqual({ name: 'Avello!', label: '' });
  });

  it('keeps a space typed at the end of a name that nobody changed', () => {
    expect(rebaseArtistDraft({ name: 'Avello ', label: '' }, before, { ...fresh, name: 'Avello' })).toEqual({ name: 'Avello ', label: 'NL' });
  });
});

describe('a held artist draft', () => {
  const v1 = artist({ links: { spotify: 'https://s/1', instagram: 'https://i/1' } });
  const v2 = artist({ name: 'Avello!', links: { instagram: 'https://i/1' }, updatedAt: '2026-01-02T00:00:00Z' });
  const typed = { ...emptyArtistDraft(v1), addLink: 'https://x.test', removed: ['spotify', 'instagram'], base: v1 };

  it('sends only what was typed when a newer version of the row is under it', () => {
    // A link that is already gone is no longer an edit.
    expect(artistDraftChanges(v2, artistDraftOn(v2, typed))).toEqual({ addLink: 'https://x.test', removeLinks: ['instagram'] });
    expect(artistDraftOn(v2, undefined)).toEqual(emptyArtistDraft(v2));
  });

  it('is empty after its own save, and holds only what was typed while the save ran', () => {
    const sent = artistDraftOn(v1, typed);
    expect(artistDraftHasChanges(v2, settleArtistDraft(v1, typed, sent, v2))).toBe(false);
    const during = { ...typed, name: 'Avello Live', label: 'NL', addLink: 'https://x.test/2', removed: [...typed.removed, 'x'] };
    expect(settleArtistDraft(v1, during, sent, v2)).toEqual({ name: 'Avello Live', label: 'NL', addLink: 'https://x.test/2', removed: ['x'], base: v2 });
  });

  it('keeps the saved name when a refresh showed the save before its reply, and a link was typed in between', () => {
    const saved = artist({ name: 'AVELLO', updatedAt: '2026-01-02T00:00:00Z' });
    const sent = { ...emptyArtistDraft(v1), name: 'AVELLO' };
    const during = { ...artistDraftOn(saved, { ...sent, base: v1 }), addLink: 'https://x.test', base: saved };
    expect(artistDraftChanges(saved, artistDraftOn(saved, settleArtistDraft(v1, during, sent, saved)))).toEqual({ addLink: 'https://x.test' });
  });

  it('sends no old name back after a save on a newer version than the text was typed on', () => {
    const held = { ...emptyArtistDraft(v1), addLink: 'https://x.test', base: v1 };
    const v3 = { ...v2, updatedAt: '2026-01-03T00:00:00Z' };
    expect(artistDraftChanges(v3, artistDraftOn(v3, settleArtistDraft(v2, held, artistDraftOn(v2, held), v3)))).toEqual({});
  });

  it('goes with the artist that a merge took away, and only that one', () => {
    const other = { ...typed, base: { ...v1, id: 'a2' } };
    expect(dropArtistDraft({ a1: typed, a2: other }, 'a1')).toEqual({ a2: other });
    expect(hasArtistEdits(dropArtistDraft({ a1: typed }, 'a1'), [])).toBe(false);
  });

  it('counts as unsaved also when a search took its row off the list', () => {
    expect(hasArtistEdits({ a1: typed }, [])).toBe(true);
    expect(hasArtistEdits({ a1: { ...emptyArtistDraft(v1), base: v1 } }, [])).toBe(false);
    // Untouched fields follow the row, so a teammate's rename is not an edit of this person.
    expect(hasArtistEdits({ a1: { ...emptyArtistDraft(v1), base: v1 } }, [v2])).toBe(false);
  });
});

describe('artist rows', () => {
  const row = (over: Partial<AdminArtistRow> = {}): AdminArtistRow => ({ ...artist(), alsoOn: 0, sameName: false, linkCount: 0, ...over });
  const newer = row({ name: 'Saved', updatedAt: '2026-01-02T00:00:00Z' });

  it('a late list reply never puts an older version over a newer one', () => {
    const other = row({ id: 'a2' });
    expect(keepNewerArtists([newer], [row(), other])).toEqual([newer, other]);
    expect(keepNewerArtists([row()], [newer])).toEqual([newer]);
  });

  it('a save answer replaces its row, unless the list already has a newer version', () => {
    expect(replaceArtistRow([row({ alsoOn: 2 })], artist({ name: 'Saved' }))).toEqual([row({ alsoOn: 2, name: 'Saved' })]);
    expect(replaceArtistRow([newer], artist())).toEqual([newer]);
  });
});

describe('merge fields', () => {
  it('lists only the fields where both artists differ', () => {
    const a = artist({ label: 'NL', links: { spotify: 'https://s/1', instagram: 'https://i/1' }, genres: ['house'] });
    const b = artist({ id: 'a2', label: '', links: { spotify: 'https://s/2' }, genres: ['house'] });
    expect(differingMergeFields(a, b).map((o) => o.field)).toEqual(['label', 'link:spotify']);
  });

  it('maps choices to survivor and loser', () => {
    expect(buildMergePick({ name: 'other', 'link:spotify': 'this' }, 'this')).toEqual({ name: 'loser', links: { spotify: 'survivor' } });
    expect(buildMergePick({ name: 'other' }, 'other')).toEqual({ name: 'survivor' });
    expect(buildMergePick({}, 'this')).toEqual({});
  });
});
