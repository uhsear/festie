// Runs the load, save and verify code of the two phone admin artist screens over one bag of state (no RN renderer in mobile vitest).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import { MANAGE_ARTISTS_COPY } from '@festie/shared/constants/manageArtistsCopy';
import * as services from '@festie/shared/services';

type Row = Record<string, unknown>;
type Artist = services.AdminArtistRow;
type Handlers = {
  load: () => Promise<void>;
  save: (artist: Artist) => Promise<void>;
  verify: (artist: Artist) => Promise<void>;
  patchDraft: (artist: Artist, patch: Partial<services.ArtistDraft>) => void;
  draftOf: (artist: Artist) => services.ArtistDraft;
  onMerged: (goneId: string) => void;
};

const artist = (over: Partial<Artist> = {}) =>
  ({ id: 'a1', name: 'Avello', label: '', links: {}, photo: null, genres: [], spotifyId: null, updatedAt: 'v1', alsoOn: 0, sameName: false, linkCount: 0, ...over }) as Artist;

describe.each([
  ['artists', 'const refreshStale = async'],
  ['festival-links', 'const requestSave = '],
])('app/admin/%s.tsx, text typed in a row', (name, endOfHandlers) => {
  const src = readFileSync(join(__dirname, `../app/admin/${name}.tsx`), 'utf8');
  const between = (from: string, to: string) => {
    const start = src.indexOf(from);
    const end = src.indexOf(to, start);
    expect(start, `marker not found: ${from}`).toBeGreaterThan(-1);
    expect(end, `marker not found: ${to}`).toBeGreaterThan(start);
    return src.slice(start, end);
  };
  const onMerged = () => between('onMerged={', 'onStale=').trim().replace(/^onMerged=\{([\s\S]*)\}$/, 'const onMerged = $1;');
  const js = () =>
    ts.transpileModule([between('const load = useCallback(', 'useEffect('), between('const draftOf = ', endOfHandlers), onMerged()].join('\n'), {
      compilerOptions: { target: ts.ScriptTarget.ES2022 },
    }).outputText;

  const open = () => {
    const state: Row & { artists: Artist[] } = { artists: [artist({ verified: false })], drafts: {}, notice: null };
    const set = (key: string) => (next: unknown) => {
      state[key] = typeof next === 'function' ? next(state[key]) : next;
    };
    const list = vi.fn(async (): Promise<Artist[]> => []);
    const updateArtist = vi.fn(async (..._args: unknown[]): Promise<unknown> => ({ artist: artist({ updatedAt: 'v9' }) }));
    const verifyArtist = vi.fn(async (): Promise<unknown> => artist({ verified: true, updatedAt: 'v2' }));
    const latestLoad = { current: 0 };
    const code = js();
    /** One call is one render: the handlers it returns close over the state of that moment. */
    const screen = () => {
      const scope: Row = {
        ...services, ...state, updateArtist, verifyArtist, searchArtists: list, listFestivalArtists: list, latestLoad,
        api: { get: async () => ({}) }, scope: 'all', query: '', festivalId: 'f1', asked: new Set(),
        useCallback: (fn: unknown) => fn,
        MANAGE_ARTISTS_COPY, mapErrorToUserMessage: (_err: unknown, text: string) => text,
        setArtists: set('artists'), setDrafts: set('drafts'), setNotice: set('notice'),
      };
      for (const setter of new Set(code.match(/\bset[A-Z]\w*(?=\()/g))) scope[setter] ??= vi.fn();
      return new Function(...Object.keys(scope), `${code}; return { load, save, verify, patchDraft, draftOf, onMerged };`)(...Object.values(scope)) as Handlers;
    };
    const row = () => state.artists[0]!;
    const type = (patch: Partial<services.ArtistDraft>) => screen().patchDraft(row(), patch);
    const drafts = () => state.drafts as Record<string, services.HeldArtistDraft>;
    return { screen, row, type, list, updateArtist, drafts, notice: () => state.notice, draft: () => screen().draftOf(row()) };
  };

  it('stays when it lands while a save of the row runs, and the next save sends it with the new version', async () => {
    const e = open();
    e.type({ name: 'AVELLO', addLink: 'https://x.com/avello' });
    e.updateArtist.mockImplementationOnce(async () => {
      e.type({ name: 'AVELLO Live' });
      return { artist: artist({ name: 'AVELLO', updatedAt: 'v2' }) };
    });
    await e.screen().save(e.row());
    expect(e.draft()).toMatchObject({ name: 'AVELLO Live', addLink: '' });
    e.updateArtist.mockResolvedValueOnce({ artist: artist({ name: 'AVELLO Live', updatedAt: 'v3' }) });
    await e.screen().save(e.row());
    expect(e.updateArtist).toHaveBeenLastCalledWith('a1', 'v2', { name: 'AVELLO Live' });
    expect(services.artistDraftHasChanges(e.row(), e.draft())).toBe(false);
  });

  it('stays when a refresh brings a newer version, and no old value goes back', async () => {
    const e = open();
    e.type({ addLink: 'https://x.com/avello' });
    e.list.mockResolvedValueOnce([artist({ name: 'Avello NL', updatedAt: 'v2' })]);
    await e.screen().load();
    expect(e.draft()).toMatchObject({ name: 'Avello NL', addLink: 'https://x.com/avello' });
    await e.screen().save(e.row());
    expect(e.updateArtist).toHaveBeenCalledWith('a1', 'v2', { addLink: 'https://x.com/avello' });
  });

  it('is asked about once when a refresh brought another name than the typed one', async () => {
    const e = open();
    e.type({ name: 'AVELLO' });
    e.list.mockResolvedValueOnce([artist({ name: 'Avello NL', updatedAt: 'v2' })]);
    await e.screen().load();
    e.type({ addLink: 'https://x.com/avello' });
    await e.screen().save(e.row());
    expect(e.updateArtist).not.toHaveBeenCalled();
    expect(e.notice()).toEqual({ text: 'Someone changed the name to "Avello NL". Your text is still here. Save again to use yours instead.', error: true });
    await e.screen().save(e.row());
    expect(e.updateArtist).toHaveBeenCalledWith('a1', 'v2', { name: 'AVELLO', addLink: 'https://x.com/avello' });
  });

  it('a list that was asked for before a save never puts the old version back', async () => {
    const e = open();
    e.type({ name: 'AVELLO' });
    e.updateArtist.mockResolvedValueOnce({ artist: artist({ name: 'AVELLO', updatedAt: 'v2' }) });
    let answer: (rows: Artist[]) => void = () => {};
    e.list.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const loading = e.screen().load();
    await e.screen().save(e.row());
    answer([artist()]);
    await loading;
    expect(e.row()).toMatchObject({ name: 'AVELLO', updatedAt: 'v2' });
  });

  it('stays when the row is verified', async () => {
    const e = open();
    e.type({ addLink: 'https://x.com/avello' });
    await e.screen().verify(e.row());
    expect(e.row()).toMatchObject({ verified: true, updatedAt: 'v2' });
    expect(e.draft().addLink).toBe('https://x.com/avello');
  });

  it('is guarded on leaving also when a search took its row off the list', () => {
    expect(src).toContain('useUnsavedGuard(hasArtistEdits(drafts, artists');
  });

  it('goes with an artist that is merged away, and the text for the artist that stays is kept', () => {
    const e = open();
    e.type({ addLink: 'https://x.com/avello' });
    e.screen().patchDraft(artist({ id: 'a2' }), { name: 'Avello NL' });
    e.screen().onMerged('a1');
    expect(Object.keys(e.drafts())).toEqual(['a2']);
    expect(services.hasArtistEdits(e.drafts(), [])).toBe(true);
    e.screen().onMerged('a2');
    expect(services.hasArtistEdits(e.drafts(), [])).toBe(false);
  });
});

it.each([
  ['this', 'a2'],
  ['other', 'a1'],
])('the merge panel names the artist that is gone when "%s" stays', async (survivor, goneId) => {
  const src = readFileSync(join(__dirname, '../components/admin/ArtistMergePanel.tsx'), 'utf8');
  const code = ts.transpileModule(src.slice(src.indexOf('const winner = '), src.indexOf('const radio = ')), {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const use = { festivals: [], counts: { sets: 1, lineupEntries: 0 } };
  const onMerged = vi.fn();
  const scope: Row = {
    ...services, artist: artist(), other: artist({ id: 'a2' }), uses: { this: use, other: use }, survivor, choice: {}, ask: vi.fn(), onMerged,
    onClose: vi.fn(), mergeArtists: async () => ({}), withReauth: (run: () => unknown) => run(),
    setConfirming: vi.fn(), setError: vi.fn(), setBusy: vi.fn(),
  };
  await (new Function(...Object.keys(scope), `${code}; return merge;`)(...Object.values(scope)) as () => Promise<void>)();
  expect(onMerged).toHaveBeenCalledWith(goneId);
});
