// Runs the edit, save and create code of the phone organizer artist screen over one bag of state (no RN renderer in mobile vitest).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import { MANAGE_ARTISTS_COPY } from '@festie/shared/constants/manageArtistsCopy';
import * as services from '@festie/shared/services';
import { ApiClientError } from '@festie/shared/services/api';
import { isWebAddress } from '@festie/shared/services/organizer';

type Row = Record<string, unknown>;
type Artist = services.AdminArtistRow;
type Draft = { name: string; label: string; addLink: string };
type Handlers = {
  startEdit: (artist: Artist) => void;
  type: (patch: Partial<Draft>) => void;
  orAsk: (next: () => void) => void;
  closeForm: () => void;
  save: () => Promise<void>;
  create: () => Promise<void>;
};

const artist = (over: Partial<Artist> = {}) =>
  ({ id: 'a1', name: 'Avello', label: '', links: {}, photo: null, genres: [], spotifyId: null, updatedAt: 'v1', alsoOn: 0, sameName: false, linkCount: 0, ...over }) as Artist;

const src = readFileSync(join(__dirname, '../app/manage/artists.tsx'), 'utf8');
const between = (from: string, to: string) => {
  const start = src.indexOf(from);
  const end = src.indexOf(to, start);
  expect(start, `marker not found: ${from}`).toBeGreaterThan(-1);
  expect(end, `marker not found: ${to}`).toBeGreaterThan(start);
  return src.slice(start, end);
};
const code = () =>
  ts.transpileModule([between('const EMPTY_DRAFT', 'type Note'), between('const editDirty', 'const dirty ='), between('/** Runs `next`', 'const shell =')].join('\n'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;

const open = () => {
  const state = {
    editing: null as Artist | null, draft: { name: '', label: '', addLink: '' }, discarding: null as (() => void) | null, note: null as Row | null,
    found: [artist()] as Artist[] | null, newName: '', newLabel: '', newLink: '',
  };
  const set = (key: keyof typeof state) => (next: unknown) => {
    (state as Row)[key] = typeof next === 'function' ? next(state[key]) : next;
  };
  const updateManageArtist = vi.fn(async (..._args: unknown[]): Promise<unknown> => ({ status: 'saved', artist: artist({ updatedAt: 'v9' }), festivalsUpdated: 1 }));
  const createManageArtist = vi.fn(async (..._args: unknown[]): Promise<unknown> => artist({ id: 'a2' }));
  const form = { current: null };
  /** One call is one render: the handlers it returns close over the state of that moment. */
  const screen = () => {
    const scope: Row = {
      ...services, ...state, form, updateManageArtist, createManageArtist, isWebAddress, organization: { id: 'org-a' }, refresh: vi.fn(async () => {}),
      COPY: MANAGE_ARTISTS_COPY, mapErrorToUserMessage: (_err: unknown, text: string) => text,
      setEditing: set('editing'), setDraft: set('draft'), setNote: set('note'), setFound: set('found'),
      setNewName: set('newName'), setNewLabel: set('newLabel'), setNewLink: set('newLink'),
      // React runs a function given to a setter: the screen stores one, so it wraps it.
      setDiscarding: set('discarding'), setBusy: vi.fn(), setEditTried: vi.fn(), setCreateTried: vi.fn(),
    };
    return new Function(...Object.keys(scope), `${code()}; return { startEdit, type, orAsk, closeForm, save, create };`)(...Object.values(scope)) as Handlers;
  };
  return { state, screen, updateManageArtist, createManageArtist };
};

describe('app/manage/artists.tsx, text typed while a save runs', () => {
  it('stays, and the next save sends only that with the new version', async () => {
    const e = open();
    e.screen().startEdit(artist());
    e.screen().type({ name: 'AVELLO', addLink: 'https://x.example' });
    e.updateManageArtist.mockImplementationOnce(async () => {
      e.screen().type({ name: 'AVELLO Live' });
      return { status: 'saved', artist: artist({ name: 'AVELLO', updatedAt: 'v2' }), festivalsUpdated: 1 };
    });
    await e.screen().save();
    expect(e.state.draft).toEqual({ name: 'AVELLO Live', label: '', addLink: '' });
    expect(e.state.note).toEqual({ text: 'Saved. 1 festival updated. What you typed after that is still here. Save again to send it.', keepPosition: true });
    e.updateManageArtist.mockResolvedValueOnce({ status: 'saved', artist: artist({ name: 'AVELLO Live', updatedAt: 'v3' }), festivalsUpdated: 1 });
    await e.screen().save();
    expect(e.updateManageArtist).toHaveBeenLastCalledWith('a1', 'v2', { name: 'AVELLO Live' }, 'org-a');
    expect(e.state.editing).toBeNull();
    expect(e.state.found![0]).toMatchObject({ name: 'AVELLO Live', updatedAt: 'v3' });
  });

  it('stays when the save became a suggestion, and the text that was sent does not go twice', async () => {
    const e = open();
    e.screen().startEdit(artist());
    e.screen().type({ addLink: 'https://x.example' });
    e.updateManageArtist.mockImplementationOnce(async () => {
      e.screen().type({ label: 'NL' });
      return { status: 'suggested', suggestionId: 's1', message: 'Sent for review.' };
    });
    await e.screen().save();
    expect(e.state.editing).toMatchObject({ id: 'a1', updatedAt: 'v1' });
    expect(e.state.draft).toEqual({ name: 'Avello', label: 'NL', addLink: '' });
  });

  it('asks once, with their value, when somebody else changed the same field', async () => {
    const e = open();
    e.screen().startEdit(artist());
    e.screen().type({ addLink: 'https://x.example' });
    e.updateManageArtist.mockImplementationOnce(async () => {
      e.screen().type({ name: 'AVELLO' });
      throw new ApiClientError('changed', 409, 'ARTIST_CHANGED', undefined, false, { artist: artist({ name: 'Avello NL', updatedAt: 'v2' }) });
    });
    await e.screen().save();
    expect(e.state.note).toEqual({ text: 'Someone changed the name to "Avello NL". Your text is still here. Save again to use yours instead.', error: true });
    await e.screen().save();
    expect(e.updateManageArtist).toHaveBeenLastCalledWith('a1', 'v2', { name: 'AVELLO', addLink: 'https://x.example' }, 'org-a');
    expect(e.updateManageArtist).toHaveBeenCalledTimes(2);
  });

  it('does not open a form again that was discarded, and leaves the form opened after it alone', async () => {
    const e = open();
    e.screen().startEdit(artist());
    e.screen().type({ name: 'AVELLO' });
    e.updateManageArtist.mockImplementationOnce(async () => {
      e.screen().closeForm();
      e.screen().startEdit(artist({ id: 'a3', name: 'Cyclops' }));
      e.screen().type({ label: 'UK' });
      throw new ApiClientError('changed', 409, 'ARTIST_CHANGED', undefined, false, { artist: artist({ updatedAt: 'v2' }) });
    });
    await e.screen().save();
    expect(e.state.editing).toMatchObject({ id: 'a3' });
    expect(e.state.draft).toEqual({ name: 'Cyclops', label: 'UK', addLink: '' });
  });

  it('leaves the form opened after a discarded one alone when the first save succeeds', async () => {
    const e = open();
    e.screen().startEdit(artist());
    e.screen().type({ name: 'AVELLO' });
    e.updateManageArtist.mockImplementationOnce(async () => {
      e.screen().closeForm();
      e.screen().startEdit(artist({ id: 'a3', name: 'Cyclops' }));
      e.screen().type({ label: 'UK' });
      return { status: 'saved', artist: artist({ name: 'AVELLO', updatedAt: 'v2' }), festivalsUpdated: 1 };
    });
    await e.screen().save();
    expect(e.state.note).toEqual({ text: 'Saved. 1 festival updated.' });
    expect(e.state.editing).toMatchObject({ id: 'a3', name: 'Cyclops' });
    expect(e.state.draft).toEqual({ name: 'Cyclops', label: 'UK', addLink: '' });
    await e.screen().save();
    expect(e.updateManageArtist).toHaveBeenLastCalledWith('a3', 'v1', { label: 'UK' }, 'org-a');
  });

  it('closes the discard question when the save it was asked over succeeds', async () => {
    const e = open();
    e.screen().startEdit(artist());
    e.screen().type({ name: 'AVELLO' });
    e.updateManageArtist.mockImplementationOnce(async () => {
      const { orAsk, closeForm } = e.screen();
      orAsk(closeForm);
      expect(e.state.discarding).not.toBeNull();
      return { status: 'saved', artist: artist({ name: 'AVELLO', updatedAt: 'v2' }), festivalsUpdated: 1 };
    });
    await e.screen().save();
    expect(e.state.editing).toBeNull();
    expect(e.state.discarding).toBeNull();
  });

  it('takes the new name of a teammate when only a link was typed, and the next save sends only the link', async () => {
    const e = open();
    e.screen().startEdit(artist());
    e.screen().type({ addLink: 'https://x.example' });
    e.updateManageArtist.mockRejectedValueOnce(
      new ApiClientError('changed', 409, 'ARTIST_CHANGED', undefined, false, { artist: artist({ name: 'Avello NL', updatedAt: 'v2' }) }),
    );
    await e.screen().save();
    expect(e.state.draft).toEqual({ name: 'Avello NL', label: '', addLink: 'https://x.example' });
    await e.screen().save();
    expect(e.updateManageArtist).toHaveBeenLastCalledWith('a1', 'v2', { addLink: 'https://x.example' }, 'org-a');
  });

  it('stays in the create form', async () => {
    const e = open();
    e.state.newName = 'New One';
    e.createManageArtist.mockImplementationOnce(async () => {
      e.state.newLabel = 'UK';
      return artist({ id: 'a2', name: 'New One' });
    });
    await e.screen().create();
    expect(e.state).toMatchObject({ newName: '', newLabel: 'UK' });
  });

  it('stays in the create form, also in a field that was sent', async () => {
    const e = open();
    Object.assign(e.state, { newName: 'New One', newLabel: 'UK', newLink: 'https://x.example' });
    e.createManageArtist.mockImplementationOnce(async () => {
      Object.assign(e.state, { newName: 'Next One', newLink: 'https://y.example' });
      return artist({ id: 'a2', name: 'New One' });
    });
    await e.screen().create();
    expect(e.state).toMatchObject({ newName: 'Next One', newLabel: '', newLink: 'https://y.example' });
  });

  it('stays when it is only a link, and the screen does not scroll away from it', async () => {
    const e = open();
    e.screen().startEdit(artist());
    e.screen().type({ name: 'AVELLO' });
    e.updateManageArtist.mockImplementationOnce(async () => {
      e.screen().type({ addLink: 'https://x.example' });
      return { status: 'saved', artist: artist({ name: 'AVELLO', updatedAt: 'v2' }), festivalsUpdated: 1 };
    });
    await e.screen().save();
    expect(e.state.draft).toEqual({ name: 'AVELLO', label: '', addLink: 'https://x.example' });
    expect(e.state.note).toMatchObject({ keepPosition: true });
  });

  it('is safe from Edit on another artist, which is off until the answer arrives', () => {
    expect(src).toMatch(/disabled=\{busy === 'save' && !!editing\} onPress=\{\(\) => orAsk\(\(\) => startEdit\(artist\)\)\}/);
  });

  it('is asked about before Cancel or Edit on another artist drops it, and only then', () => {
    const e = open();
    e.screen().startEdit(artist());
    const next = vi.fn();
    e.screen().orAsk(next);
    expect(next).toHaveBeenCalledTimes(1);
    e.screen().type({ label: 'NL' });
    e.screen().orAsk(next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(e.state.discarding).toBe(next);
    expect(src).toContain('onPress={() => orAsk(closeForm)}');
    expect(src).toContain('onPress={() => orAsk(() => startEdit(artist))}');
    expect(src).toMatch(/onConfirm=\{\(\) => \{\s+setDiscarding\(null\);\s+discarding\?\.\(\);/);
  });

  it('keeps its form in view when the row leaves the list', () => {
    expect(src).toContain('[editing, ...listed] : listed');
    expect(src).toContain('{rows.map((artist) => (');
  });
});
