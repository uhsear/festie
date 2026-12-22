import { describe, it, expect, vi } from 'vitest';

vi.mock('./api', () => ({ api: {}, ApiClientError: class extends Error {} }));

import { artistDraftChanges, artistDraftHasChanges, buildMergePick, differingMergeFields, emptyArtistDraft, rebaseArtistDraft } from './adminArtists';
import type { AdminArtist } from './adminArtists';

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
