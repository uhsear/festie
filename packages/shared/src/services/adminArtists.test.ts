import { describe, it, expect, vi } from 'vitest';

vi.mock('./api', () => ({ api: {}, ApiClientError: class extends Error {} }));

import {
  artistChangedText,
  artistDraftChanges,
  artistDraftClash,
  artistDraftHasChanges,
  artistDraftOn,
  askedArtistDraft,
  buildMergePick,
  differingMergeFields,
  dropArtistDraft,
  emptyArtistDraft,
  fieldsToAsk,
  hasArtistEdits,
  keepNewerArtists,
  rebaseArtistDraft,
  replaceArtistRow,
  settleArtistDraft,
  typedDuringArtistSave,
  typeInArtistDraft,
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

describe('a field that somebody else changed too', () => {
  const v1 = artist();
  const v2 = artist({ name: 'Avello NL', label: 'NL', updatedAt: '2026-01-02T00:00:00Z' });
  const typed = (over: object) => ({ ...emptyArtistDraft(v1), base: v1, ...over });

  it('is a clash only when this person typed another value in it', () => {
    expect(artistDraftClash(typed({ name: 'AVELLO' }), v1, v2)).toEqual(['name']);
    expect(artistDraftClash(typed({ name: ' Avello NL ', label: 'DE' }), v1, v2)).toEqual(['label']);
    expect(artistDraftClash(typed({ addLink: 'https://x.test' }), v1, v2)).toEqual([]);
    // An empty name is never sent, so it replaces nothing.
    expect(artistDraftClash(typed({ name: '' }), v1, v2)).toEqual([]);
  });

  it('is asked about once, also when more was typed after the newer version came in', () => {
    const held = typeInArtistDraft(v2, typed({ name: 'AVELLO' }), { label: 'NL, live' });
    expect(fieldsToAsk(v2, held)).toEqual(['name']);
    expect(fieldsToAsk(v2, { ...held, name: 'Avello NL' })).toEqual([]);
    const asked = askedArtistDraft({ a1: held }, v2, ['name']);
    expect(asked.a1).toMatchObject({ name: 'AVELLO', label: 'NL, live', base: v2 });
    expect(fieldsToAsk(v2, asked.a1)).toEqual([]);
    // A newer change is a new question. A field that no question named stays one to ask about.
    expect(fieldsToAsk(artist({ name: 'Third', label: 'NL', updatedAt: '2026-01-03T00:00:00Z' }), asked.a1)).toEqual(['name']);
    expect(fieldsToAsk(v2, askedArtistDraft({ a1: held }, v2, []).a1)).toEqual(['name']);
    expect(askedArtistDraft({}, v2, ['name'])).toEqual({});
  });

  it('is named with the value of the other person', () => {
    expect(artistChangedText(v2, [])).toBe('Someone changed this artist. Your edits are still here. Save again to apply them.');
    expect(artistChangedText(v2, ['name', 'label'])).toBe(
      'Someone changed the name to "Avello NL" and changed the note to "NL". Your text is still here. Save again to use yours instead.',
    );
    expect(artistChangedText(v1, ['label'])).toContain('Someone removed the note.');
  });
});

describe('typedDuringArtistSave', () => {
  const row = artist();
  const sent = { name: ' AVELLO', label: '', addLink: 'https://x.test' };
  const saved = artist({ name: 'AVELLO', updatedAt: '2026-01-02T00:00:00Z' });

  it('is null when nothing was typed after the save started', () => {
    expect(typedDuringArtistSave(row, sent, sent, saved)).toBeNull();
    // A suggestion saves nothing yet, so the form goes back to the row.
    expect(typedDuringArtistSave(row, sent, sent, row)).toBeNull();
  });

  it('is what was typed, also a space at the end or a cleared field', () => {
    expect(typedDuringArtistSave(row, { ...sent, label: 'NL' }, sent, saved)).toEqual({ name: 'AVELLO', label: 'NL', addLink: '' });
    expect(typedDuringArtistSave(row, { ...sent, name: ' AVELLO ' }, sent, saved)).toEqual({ name: ' AVELLO ', label: '', addLink: '' });
    expect(typedDuringArtistSave(row, { ...sent, name: '' }, sent, saved)).toEqual({ name: '', label: '', addLink: '' });
  });

  it('is what was typed when that is only a link', () => {
    const onlyName = { ...sent, addLink: '' };
    expect(typedDuringArtistSave(row, { ...onlyName, addLink: 'https://y.test' }, onlyName, saved)).toEqual({ name: 'AVELLO', label: '', addLink: 'https://y.test' });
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
