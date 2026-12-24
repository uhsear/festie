import { describe, expect, it } from 'vitest';
import { ADMIN_CHUNK, adminOnlyUrls } from '../swPrecache';

const entries = (...names: string[]) => names.map((name) => ({ url: `assets/${name}.js` }));
const sources = (map: Record<string, string>) => (url: string) => map[url.replace(/^assets\//, '').replace(/\.js$/, '')];

describe('ADMIN_CHUNK', () => {
  it.each([
    'assets/AdminUsers-C91D6AvB.js',
    'assets/admin-CnRBG_1f.js',
    'assets/adminQueries-DL6bPLB-.js',
    'assets/adminStyles-d6DjUhPE.js',
    'assets/festivalAdmin-DbuPnSqh.js',
    'assets/adminFestivalTools-B7o2ysA7.js',
    'assets/LineupImport-BZgr3Bq3.js',
    'assets/lineupImport-B6-pEnG6.js',
    'assets/manage-DRVnM7Gm.js',
    'assets/FestivalArtists-Dgr-qyJc.js',
    'assets/SelectionBar-BsNXQzy4.js',
  ])('matches %s', (url) => expect(ADMIN_CHUNK.test(url)).toBe(true));

  it.each([
    'assets/index-DDJqLU2r.js',
    'assets/Cards-abc.js',
    'assets/crew-abc.js',
    'assets/manageTeamCopy-abc.js',
    'fonts/admin.css',
    'assets/AdminUsers-abc.css',
  ])('leaves %s precached', (url) => expect(ADMIN_CHUNK.test(url)).toBe(false));
});

describe('adminOnlyUrls', () => {
  it('drops an admin chunk that no kept chunk imports', () => {
    const dropped = adminOnlyUrls(
      entries('index-a', 'AdminUsers-b'),
      sources({ 'index-a': 'import{x}from"./react-core-c.js";import("./AdminUsers-b.js")', 'AdminUsers-b': 'export{}' }),
    );
    expect([...dropped]).toEqual(['assets/AdminUsers-b.js']);
  });

  it('keeps an admin-named chunk that a kept chunk imports statically, or its route fails to load offline', () => {
    const dropped = adminOnlyUrls(
      entries('crew-a', 'admin-b', 'AdminUsers-c'),
      sources({ 'crew-a': 'import{a}from"./admin-b.js";', 'admin-b': 'export{}', 'AdminUsers-c': 'import{a}from"./admin-b.js";' }),
    );
    expect([...dropped]).toEqual(['assets/AdminUsers-c.js']);
  });

  it('follows a chain: a kept chunk keeps its admin dependency, which keeps its own', () => {
    const dropped = adminOnlyUrls(
      entries('crew-a', 'AdminFestivals-b', 'festivalAdmin-c', 'AdminUsers-d'),
      sources({
        'crew-a':"import{a}from'./AdminFestivals-b.js'",
        'AdminFestivals-b': 'import"./festivalAdmin-c.js"',
        'festivalAdmin-c': 'export{}',
        'AdminUsers-d': 'export{}',
      }),
    );
    expect([...dropped]).toEqual(['assets/AdminUsers-d.js']);
  });

  it('treats a dynamic import as online-only, so the admin chunk is still dropped', () => {
    const dropped = adminOnlyUrls(
      entries('index-a', 'AdminUsers-b'),
      sources({ 'index-a': 'const m=()=>import("./AdminUsers-b.js")' }),
    );
    expect(dropped.has('assets/AdminUsers-b.js')).toBe(true);
  });

  it('does not touch entries outside assets/', () => {
    const dropped = adminOnlyUrls([{ url: 'index.html' }, { url: 'fonts/a.woff2' }], () => undefined);
    expect(dropped.size).toBe(0);
  });
});
