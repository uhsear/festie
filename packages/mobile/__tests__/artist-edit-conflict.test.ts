// Runs the save code of the two phone admin artist screens over one bag of state (no RN renderer in mobile vitest).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import { MANAGE_ARTISTS_COPY } from '@festie/shared/constants/manageArtistsCopy';
import * as services from '@festie/shared/services';
import { ApiClientError } from '@festie/shared/services/api';

type Row = Record<string, unknown>;
type Artist = services.AdminArtistRow;
type Handlers = { save: (artist: Artist) => Promise<void>; patchDraft: (artist: Artist, patch: Partial<services.ArtistDraft>) => void };

const artist = (over: Partial<Artist> = {}) =>
  ({ id: 'a1', name: 'Avello', label: '', links: {}, photo: null, genres: [], spotifyId: null, updatedAt: 'v1', alsoOn: 0, sameName: false, linkCount: 0, ...over }) as Artist;

describe.each(['artists', 'festival-links'])('app/admin/%s.tsx, when someone else changed the artist first', (name) => {
  const src = readFileSync(join(__dirname, `../app/admin/${name}.tsx`), 'utf8');
  const start = src.indexOf('const draftOf = ');
  const end = src.indexOf('const verify = async', start);
  const js = ts.transpileModule(src.slice(start, end).replace(/const requestSave[\s\S]*$/, ''), {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;

  it('keeps what was typed, and the next save sends only that with the new version', async () => {
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const state: Row & { artists: Artist[] } = { artists: [artist()], drafts: {}, notice: null };
    const set = (key: string) => (next: unknown) => {
      state[key] = typeof next === 'function' ? next(state[key]) : next;
    };
    const updateArtist = vi.fn(async (..._args: unknown[]): Promise<unknown> => ({ artist: artist({ updatedAt: 'v3' }) }));
    const screen = () => {
      const scope: Row = {
        ...services, ...state, updateArtist, MANAGE_ARTISTS_COPY, mapErrorToUserMessage: (_err: unknown, text: string) => text,
        setArtists: set('artists'), setDrafts: set('drafts'), setNotice: set('notice'), setAsked: vi.fn(), setBusy: vi.fn(), setRowNote: vi.fn(),
      };
      return new Function(...Object.keys(scope), `${js}; return { save, patchDraft };`)(...Object.values(scope)) as Handlers;
    };
    screen().patchDraft(state.artists[0]!, { name: 'AVELLO', addLink: 'https://x.com/avello' });
    updateArtist.mockRejectedValueOnce(
      new ApiClientError('changed', 409, 'ARTIST_CHANGED', undefined, false, { artist: artist({ label: 'NL', updatedAt: 'v2' }) }),
    );
    await screen().save(state.artists[0]!);
    expect(state.notice).toEqual({ text: MANAGE_ARTISTS_COPY.changedByOther, error: true });
    expect(state.artists[0]).toMatchObject({ name: 'Avello', label: 'NL' });
    await screen().save(state.artists[0]!);
    expect(updateArtist).toHaveBeenLastCalledWith('a1', 'v2', { name: 'AVELLO', addLink: 'https://x.com/avello' });
    expect(state.drafts).toMatchObject({ a1: { addLink: '' } });
  });
});
