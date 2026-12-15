import { describe, it, expect } from 'vitest';
import { archivedFestivalId, buildArchivedSyncNotices } from './archivedSyncNotice';

describe('archivedFestivalId', () => {
  it('prefers the id the server named, then the URL, then the body', () => {
    expect(archivedFestivalId({ url: '/festivals/u1/x' }, { details: { festivalId: 'e1' } })).toBe('e1');
    expect(archivedFestivalId({ url: '/festivals/u%201/x?y=1' })).toBe('u 1');
    expect(archivedFestivalId({ url: '/crews/c1', body: { festivalId: 'b1' } })).toBe('b1');
    expect(archivedFestivalId({ url: '/crews/c1', body: null })).toBeUndefined();
  });
});

describe('buildArchivedSyncNotices', () => {
  const names: Record<string, string> = { f1: 'Alpha', f2: 'Beta' };
  const nameOf = (id: string) => names[id];

  it('groups by festival and counts each', () => {
    const drops = [{ clientId: '1', festivalId: 'f1' }, { clientId: '2', festivalId: 'f2' }, { clientId: '3', festivalId: 'f1' }];
    expect(buildArchivedSyncNotices(drops, nameOf)).toEqual([
      'Alpha is archived. 2 changes made offline were not saved.',
      'Beta is archived. 1 change made offline was not saved.',
    ]);
  });

  it('falls back to "This festival" for an unknown name or id', () => {
    const drops = [{ clientId: '1', festivalId: 'zz' }, { clientId: '2' }];
    expect(buildArchivedSyncNotices(drops, nameOf)).toEqual([
      'This festival is archived. 1 change made offline was not saved.',
      'This festival is archived. 1 change made offline was not saved.',
    ]);
  });

  it('returns nothing for no drops', () => {
    expect(buildArchivedSyncNotices([], nameOf)).toEqual([]);
  });
});
