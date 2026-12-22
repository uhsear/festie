import { describe, it, expect } from 'vitest';
import { artistNamesOf, withArtistNames, joinArtistNames, setFromLineupEntry } from './setArtists';

describe('setArtists', () => {
  it('artistNamesOf prefers artists, then artist, then a blank entry', () => {
    expect(artistNamesOf({ artist: 'x', artists: [{ name: 'A' }, { name: 'B' }] })).toEqual(['A', 'B']);
    expect(artistNamesOf({ artist: 'Kai' })).toEqual(['Kai']);
    expect(artistNamesOf({ artist: '  ' })).toEqual(['']);
  });

  it('withArtistNames keeps links and photo by index when a middle name is blank', () => {
    const origin = [
      { name: 'A', links: { spotify: 'sa' }, photo: 'pa' },
      { name: 'B', links: { spotify: 'sb' } },
      { name: 'C', links: { spotify: 'sc' }, photo: 'pc' },
    ];
    expect(withArtistNames(origin, ['A', '', 'C'])).toEqual([origin[0], origin[2]]);
  });

  it('withArtistNames drops the id, links and photo of a slot whose name changed', () => {
    const origin = [{ id: 'art-1', name: 'Kai', links: { spotify: 's' }, photo: 'p', genres: ['house'] }];
    expect(withArtistNames(origin, ['Kai Two'])).toEqual([{ name: 'Kai Two', links: {} }]);
    expect(withArtistNames(origin, [' Kai '])).toEqual(origin);
  });

  it('withArtistNames keeps each artist id when a B2B slot is removed or the order is kept', () => {
    const origin = [
      { id: 'art-1', name: 'A', links: {} },
      { id: 'art-2', name: 'B', links: {} },
    ];
    expect(withArtistNames(origin, ['A', 'B']).map((a) => a.id)).toEqual(['art-1', 'art-2']);
    expect(withArtistNames(origin, ['A']).map((a) => a.id)).toEqual(['art-1']);
    expect(withArtistNames(origin, ['B', 'A']).map((a) => a.id)).toEqual(['art-2', 'art-1']);
  });

  it('withArtistNames gives new artists empty links and trims', () => {
    expect(withArtistNames(undefined, [' Kai '])).toEqual([{ name: 'Kai', links: {} }]);
  });

  it('joinArtistNames uses the separator', () => {
    expect(joinArtistNames(['Kai', 'Mira'])).toBe('Kai b2b Mira');
    expect(joinArtistNames(['Kai', '', 'Mira'], 'vs')).toBe('Kai vs Mira');
  });

  it('setFromLineupEntry copies the artists and the poster name, without times', () => {
    const artists = [{ id: 'art-1', name: 'Kai', links: {} }, { name: 'Mira', links: {} }];
    const set = setFromLineupEntry({ artists, displayName: 'Kai and Mira (live)' }, 'set-1', 'st-1', 'vs');
    expect(set).toEqual({
      id: 'set-1',
      artist: 'Kai vs Mira',
      stageId: 'st-1',
      startTime: '',
      endTime: '',
      artists,
      displayName: 'Kai and Mira (live)',
    });
    expect(set.artists[0]).not.toBe(artists[0]);
    expect(setFromLineupEntry({ artists, displayName: null }, 'set-1', 'st-1')).not.toHaveProperty('displayName');
  });
});
