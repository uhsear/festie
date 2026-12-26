// Runs the load and save code of the phone festival editor over one bag of state (no RN renderer in mobile vitest).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import * as services from '@festie/shared/services';
import * as sharedUtils from '@festie/shared/utils';
import * as festivalAdmin from '@festie/shared/utils/festivalAdmin';
import { MANAGE_EDIT_COPY } from '@festie/shared/constants/manageEditCopy';
import { ApiClientError } from '@festie/shared/services/api';
import * as editState from '../app/admin/festivalEditState';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = readFileSync(join(root, 'app/admin/festival-edit.tsx'), 'utf8');
const between = (from: string, to: string) => {
  const start = src.indexOf(from);
  const end = src.indexOf(to, start);
  expect(start, `marker not found: ${from}`).toBeGreaterThanOrEqual(0);
  expect(end, `marker not found: ${to}`).toBeGreaterThan(start);
  return src.slice(start, end);
};

type Row = Record<string, unknown>;
type Form = editState.FormState;
type Handlers = {
  updateForm: (updater: (f: Form) => Form) => void;
  load: () => Promise<boolean>;
  handleSave: () => Promise<void>;
  doPublish: () => Promise<void>;
  doDelete: () => Promise<void>;
  reloadAfterStale: () => Promise<void>;
  restoreEdits: () => void;
  dropKeptEdits: () => void;
  discardAndLeave: () => void;
};

const js = ts.transpileModule(
  [
    between('const updateForm = useCallback(', 'const changes = useMemo('),
    between('const load = useCallback(', 'const loadOrg = useCallback('),
    between('const offerKeptEdits = useCallback(', '// ── Navigation'),
    between('const discardAndLeave = () => {', '// Open the dedicated map editor'),
    between('const handleSave = async', '// ── Submit for review'),
    between('const doDelete = async', '// Neutral until the role is known'),
  ].join('\n'),
  { compilerOptions: { target: ts.ScriptTarget.ES2022 } },
).outputText;

const festival = (over: Row = {}): Row => ({
  id: 'f1',
  name: 'Fest',
  location: 'Here',
  timeZone: 'UTC',
  updatedAt: 'v1',
  stages: [{ id: 'st1', name: 'Main', color: '#ffffff' }],
  // The server sends no day id.
  days: [{ label: 'Friday', date: '2027-01-01', sets: [{ id: 's1', artist: 'Ana', stageId: 'st1', startTime: '20:00', endTime: '21:00' }] }],
  publishedAt: null,
  checklist: [],
  ...over,
});

/** `device` is what AsyncStorage holds. The edits a refused save kept there outlive the screen. */
async function editor({ manage = false, device = new Map<string, string>(), editingId = 'f1' as string | null } = {}) {
  let saved = festival();
  let uids = 0;
  let mounting = false;
  const backupCache = { current: new Map<string, string>() };
  const state: Row = {
    form: { stages: [], days: [] }, original: null, touched: false, updatedAt: null, expandedDays: new Set(), banner: null,
    keptKind: null, theirVersion: null, artistDrafts: {},
  };
  const set = (key: string) => (next: unknown) => {
    state[key] = typeof next === 'function' ? next(state[key]) : next;
  };
  const fetchAdminFestival = vi.fn(async () => structuredClone(saved));
  const updateAdminFestival = vi.fn(async (_id: string, _body: Row): Promise<Row> => ({}));
  const publishFestival = vi.fn(async (): Promise<void> => {});
  const createAdminFestival = vi.fn(async (): Promise<Row> => ({ id: 'f2' }));
  const deleteAdminFestival = vi.fn(async (): Promise<void> => {});
  const exits: string[] = [];
  const refs = {
    formRef: { get current() { return state.form; } },
    sentForm: { current: null },
    hasLoaded: { current: false },
    resetExpandedDays: { current: true },
    artistOrigins: { current: {} },
    askedClashes: { current: '' },
  };
  /** One call is one render: the handlers it returns close over the state of that moment. */
  const screen = () => {
    const scope: Row = {
      ...sharedUtils, ...festivalAdmin, ...services, ...editState, ...state, ...refs,
      fetchAdminFestival, updateAdminFestival, publishFestival,
      useCallback: (fn: unknown) => fn,
      uid: (prefix: string) => `${prefix}-${++uids}`,
      setLink: () => '',
      isValidDate: () => true,
      isValidTime: () => true,
      changes: sharedUtils.countFestivalChanges(state.original as never, state.form as never),
      editingId, scope: manage ? 'manage' : 'admin', manage, org: null, orgRole: 'editor', notifyPickers: true, userId: 'me', NO_ISSUES: [],
      ApiClientError, MANAGE_EDIT_COPY, backupCache,
      backupStorage: {
        getItem: (k: string) => backupCache.current.get(k) ?? null,
        setItem: (k: string, v: string) => (backupCache.current.set(k, v), device.set(k, v)),
        removeItem: (k: string) => (backupCache.current.delete(k), device.delete(k)),
      },
      AsyncStorage: { getItem: async (k: string) => device.get(k) ?? null },
      useEffect: (effect: () => void) => { if (mounting) effect(); },
      setKeptKind: set('keptKind'), setTheirVersion: set('theirVersion'), setArtistDrafts: set('artistDrafts'),
      getSetEngagement: vi.fn(async () => ({})), scrollToField: vi.fn(), goBack: () => void exits.push('go back'),
      leaveGuard: { discard: vi.fn(), allowLeave: () => void exits.push('allow') }, router: { replace: () => void exits.push('open the new festival') },
      createAdminFestival, deleteAdminFestival, withReauth: (run: () => Promise<unknown>) => run(), askReauthPassword: vi.fn(),
      setForm: set('form'), setOriginal: set('original'), setTouched: set('touched'), setUpdatedAt: set('updatedAt'),
      setExpandedDays: set('expandedDays'), setBanner: set('banner'), setFormError: (text: string | null) => set('banner')(text && { text }),
    };
    for (const name of new Set(js.match(/\bset[A-Z]\w*(?=\()/g))) scope[name] ??= vi.fn();
    const run = new Function(...Object.keys(scope), `${js}; return { updateForm, load, handleSave, doPublish, doDelete, reloadAfterStale, restoreEdits, dropKeptEdits, discardAndLeave };`);
    return run(...Object.values(scope)) as Handlers;
  };
  mounting = true;
  const first = screen();
  mounting = false;
  await first.load();
  const type = (patch: Partial<Form>) => screen().updateForm((f) => ({ ...f, ...patch }));
  return {
    state, screen, type, updateAdminFestival, fetchAdminFestival, publishFestival, createAdminFestival, deleteAdminFestival, exits,
    form: () => state.form as Form,
    serve: (next: Row) => { saved = next; },
  };
}

describe('a finished exit of the phone festival editor', () => {
  it('lets a delete go back past the question about unsaved edits, and a refused one stays', async () => {
    const e = await editor();
    e.type({ name: 'Fest 2' });
    e.deleteAdminFestival.mockRejectedValueOnce(new Error('down'));
    await e.screen().doDelete();
    expect(e.exits).toEqual([]);
    await e.screen().doDelete();
    expect(e.exits).toEqual(['allow', 'go back']);
  });

  it('lets a create open the new festival past the question', async () => {
    const e = await editor({ editingId: null });
    Object.assign(e.state, { form: { ...e.form(), ...festival({ days: [], mapConfig: null, b2bSeparator: 'b2b' }) }, touched: true });
    await e.screen().handleSave();
    expect(e.createAdminFestival).toHaveBeenCalledTimes(1);
    expect(e.exits).toEqual(['allow', 'open the new festival']);
  });
});

describe('text typed while the phone festival editor saves', () => {
  it.each(['updateAdminFestival', 'fetchAdminFestival'] as const)('survives when it lands during %s, and the next save sends it', async (step) => {
    const e = await editor();
    const day = e.form().days[0]!.id;
    e.type({ name: 'Fest 2' });
    e.serve(festival({ name: 'Fest 2', updatedAt: 'v2' }));
    e[step].mockImplementationOnce(async () => {
      e.type({ location: 'Typed while saving' });
      e.screen().updateForm((f) => editState.setSetField(f, day, 's1', 'startTime', '20:30'));
      return festival({ name: 'Fest 2', updatedAt: 'v2' });
    });
    await e.screen().handleSave();
    expect(e.form()).toMatchObject({ name: 'Fest 2', location: 'Typed while saving', days: [{ id: day, sets: [{ startTime: '20:30' }] }] });
    // The leave guard asks, the save button counts the typed fields, and the open day stays open.
    expect(e.state.touched).toBe(true);
    expect(e.state.original).toMatchObject({ name: 'Fest 2', location: 'Here' });
    expect(e.state.expandedDays).toEqual(new Set([day]));

    await e.screen().handleSave();
    expect(e.updateAdminFestival.mock.calls[1]![1]).toMatchObject({ location: 'Typed while saving', expectedUpdatedAt: 'v2' });
    expect(e.state.touched).toBe(false);
  });

  it('a new announced name renamed during its save stays one entry', async () => {
    const e = await editor();
    e.serve(festival({ lineup: [] }));
    await e.screen().load();
    e.type({ lineup: [{ artists: [{ name: 'Ana', links: {} }] }] as never });
    e.updateAdminFestival.mockImplementationOnce(async (_id, body) => {
      // The server gives an entry that comes without an id a new one.
      e.serve(festival({ lineup: (body.lineup as object[]).map((n) =>({ id: 'lu-server', ...n })), updatedAt: 'v2' }));
      e.type({ lineup: e.form().lineup!.map((n) => ({ ...n, artists: [{ name: 'Anna', links: {} }] })) as never });
      return {};
    });
    await e.screen().handleSave();
    expect(e.form().lineup!.map((n) => n.artists.map((a) => a.name))).toEqual([['Anna']]);
  });

  it('survives when the refresh after the save fails', async () => {
    const e = await editor();
    e.type({ name: 'Fest 2' });
    e.updateAdminFestival.mockImplementationOnce(async () => (e.type({ location: 'Typed' }), {}));
    e.fetchAdminFestival.mockRejectedValueOnce(new Error('down'));
    await e.screen().handleSave();
    expect(e.form()).toMatchObject({ name: 'Fest 2', location: 'Typed' });
    expect(e.state).toMatchObject({ touched: true, original: { name: 'Fest 2', location: 'Here' } });
  });

  it('keeps the old version token when a teammate saved the same field, so the next save asks', async () => {
    const e = await editor();
    e.type({ name: 'Fest 2' });
    e.updateAdminFestival.mockImplementationOnce(async () => {
      e.type({ location: 'Mine' });
      e.serve(festival({ name: 'Fest 2', location: 'Theirs', updatedAt: 'v3' }));
      return {};
    });
    await e.screen().handleSave();
    expect(e.form().location).toBe('Mine');
    await e.screen().handleSave();
    expect(e.updateAdminFestival.mock.calls[1]![1]).toMatchObject({ location: 'Mine', expectedUpdatedAt: 'v1' });
  });

  it.each([
    ['only this save moved the version', 'v2'],
    // The server refuses only a version older than the last form edit, so the version of this save stays good.
    ['a venue lookup moved the version after this save', 'v3'],
  ])('saves a name that was typed on while its own save gave it an artist id: %s', async (_, reloadedAt) => {
    const e = await editor();
    const day = e.form().days[0]!.id;
    const typeArtist = (name: string) => e.screen().updateForm((f) => editState.setSetArtistNames(f, day, 's1', undefined, [name]));
    typeArtist('New Act');
    e.updateAdminFestival.mockImplementationOnce(async () => {
      typeArtist('New Act Live');
      const mine = festival({ updatedAt: reloadedAt }) as { days: { sets: Row[] }[] };
      Object.assign(mine.days[0]!.sets[0]!, { artist: 'New Act', artists: [{ id: 'art-1', name: 'New Act', links: {} }] });
      e.serve(mine as unknown as Row);
      return { updatedAt: 'v2' };
    });
    await e.screen().handleSave();
    expect(e.form().days[0]!.sets[0]!.artist).toBe('New Act Live');
    expect(e.state.touched).toBe(true);
    await e.screen().handleSave();
    expect(e.updateAdminFestival.mock.calls[1]![1]).toMatchObject({
      expectedUpdatedAt: 'v2',
      days: [{ sets: [{ artist: 'New Act Live' }] }],
    });
  });

  it('survives a publish', async () => {
    const e = await editor();
    e.publishFestival.mockImplementationOnce(async () => e.type({ location: 'Typed' }));
    e.serve(festival({ publishedAt: '2026-10-01', updatedAt: 'v2' }));
    await e.screen().doPublish();
    expect(e.form().location).toBe('Typed');
    expect(e.state).toMatchObject({ touched: true, updatedAt: 'v2' });
  });

  it('a save with nothing typed takes the festival the server returns', async () => {
    const e = await editor();
    e.type({ name: 'fest 2' });
    e.serve(festival({ name: 'Fest 2', updatedAt: 'v2' }));
    await e.screen().handleSave();
    expect(e.form().name).toBe('Fest 2');
    expect(e.state).toMatchObject({ touched: false, updatedAt: 'v2', original: e.form() });
  });

  it('takes the values the server cleaned when the loaded version is the one this save wrote', async () => {
    const e = await editor();
    const day = e.form().days[0]!.id;
    const typeArtist = (name: string) => e.screen().updateForm((f) => editState.setSetArtistNames(f, day, 's1', undefined, [name]));
    e.type({ location: 'there' });
    typeArtist('New Act');
    e.updateAdminFestival.mockImplementationOnce(async () => {
      typeArtist('New Act Live');
      const cleaned = festival({ location: 'There', updatedAt: 'v2' }) as { days: { sets: Row[] }[] };
      Object.assign(cleaned.days[0]!.sets[0]!, { artist: 'New Act', artists: [{ id: 'art-1', name: 'New Act', links: {} }] });
      e.serve(cleaned as unknown as Row);
      return { updatedAt: 'v2' };
    });
    await e.screen().handleSave();
    expect(e.form()).toMatchObject({ location: 'There', days: [{ sets: [{ artist: 'New Act Live' }] }] });
    expect(e.state).toMatchObject({ updatedAt: 'v2', original: { location: 'There' } });
  });

  it('names the version of the save when only the refresh after it failed', async () => {
    const e = await editor();
    e.type({ name: 'Fest 2' });
    e.updateAdminFestival.mockResolvedValueOnce({ updatedAt: 'v2' });
    e.fetchAdminFestival.mockRejectedValueOnce(new Error('no signal'));
    await e.screen().handleSave();
    expect(e.state.banner).toEqual({ text: "Saved 1 change. Couldn't refresh. What you see may be out of date.", error: true });
    e.type({ location: 'There' });
    await e.screen().handleSave();
    expect(e.updateAdminFestival.mock.calls[1]![1]).toMatchObject({ name: 'Fest 2', location: 'There', expectedUpdatedAt: 'v2' });
  });
});

describe('a phone save that the server refuses because someone else saved first', () => {
  const refuse = async () => {
    throw new ApiClientError('changed', 409, 'FESTIVAL_CHANGED');
  };

  it.each([['an admin', false], ['an organizer', true]])('offers %s Reload, and the typed edits after it', async (_, manage) => {
    const e = await editor({ manage });
    e.type({ location: 'There' });
    e.updateAdminFestival.mockImplementationOnce(refuse);
    e.serve(festival({ name: 'Fest by a teammate', updatedAt: 'v2' }));
    await e.screen().handleSave();
    expect(e.state.keptKind).toBe('stale');
    expect((e.state.banner as { text: string }).text).toBe(
      `Someone saved this festival. Your changes are still in the form. ${MANAGE_EDIT_COPY.staleHint}`,
    );
    expect(e.form().location).toBe('There');

    await e.screen().reloadAfterStale();
    expect(e.form()).toMatchObject({ name: 'Fest by a teammate', location: 'Here' });
    expect(e.state.keptKind).toBe('restore');
    expect((e.state.banner as { text: string }).text).toContain(MANAGE_EDIT_COPY.restoreHint);

    e.screen().restoreEdits();
    await e.screen().handleSave();
    expect(e.updateAdminFestival.mock.calls[1]![1]).toMatchObject({ name: 'Fest by a teammate', location: 'There', expectedUpdatedAt: 'v2' });
  });

  describe('while the kept edits are still on offer', () => {
    const typeAgain = async (manage = false) => {
      const device = new Map<string, string>();
      const e = await editor({ manage, device });
      e.type({ location: 'There', name: 'Mine' });
      e.updateAdminFestival.mockImplementationOnce(refuse);
      e.serve(festival({ updatedAt: 'v2' }));
      await e.screen().handleSave();
      await e.screen().reloadAfterStale();
      e.type({ location: 'There' });
      e.updateAdminFestival.mockClear();
      return { e, device, kept: [...device] };
    };

    it.each([['an admin', false], ['an organizer', true]])('does not save for %s, and shows the offer again, until they choose', async (_, manage) => {
      const { e, device, kept } = await typeAgain(manage);
      const offer = e.state.banner as { text: string };
      await e.screen().handleSave();
      expect(e.updateAdminFestival).not.toHaveBeenCalled();
      expect([...device]).toEqual(kept);
      expect(e.state.keptKind).toBe('restore');
      // A fresh notice object scrolls the form to the offer and speaks it (useNoticeScroll).
      expect(e.state.banner).toEqual(offer);
      expect(e.state.banner).not.toBe(offer);
      expect(offer.text).toContain('Choose one before you save.');

      e.screen().restoreEdits();
      await e.screen().handleSave();
      expect(e.updateAdminFestival.mock.calls[0]![1]).toMatchObject({ name: 'Mine', location: 'There', expectedUpdatedAt: 'v2' });
    });

    it('saves only what was typed since, after Discard them', async () => {
      const { e, device } = await typeAgain();
      e.screen().dropKeptEdits();
      expect(device.size).toBe(0);
      await e.screen().handleSave();
      expect(e.updateAdminFestival.mock.calls[0]![1]).toMatchObject({ name: 'Fest', location: 'There' });
    });

    it('keeps them when the person leaves and discards what was typed since', async () => {
      const { e, device, kept } = await typeAgain();
      e.screen().discardAndLeave();
      expect([...device]).toEqual(kept);
    });

    it.each([['an admin', false], ['an organizer', true]])('asks %s again, with the new list, when a field typed since would be replaced too', async (_, manage) => {
      const { e, device } = await typeAgain(manage);
      const day = e.form().days[0]!.id;
      e.type({ location: 'Typed' });
      e.screen().restoreEdits();
      expect(e.state.theirVersion).toEqual(['Location: theirs "Typed", yours "There".']);
      // A new value in a field that is already on the list.
      const offer = e.state.banner;
      e.type({ location: 'Typed later' });
      e.screen().restoreEdits();
      expect(e.state.theirVersion).toEqual(['Location: theirs "Typed later", yours "There".']);
      expect(e.form().location).toBe('Typed later');
      // A fresh notice object scrolls to the new list and speaks the offer again (useNoticeScroll).
      expect(e.state.banner).toEqual(offer);
      expect(e.state.banner).not.toBe(offer);
      // A field that was not on the list.
      e.type({ name: 'Typed' });
      e.screen().restoreEdits();
      expect(e.state.theirVersion).toEqual(['Name: theirs "Typed", yours "Mine".', 'Location: theirs "Typed later", yours "There".']);
      expect(e.form().name).toBe('Typed');
      // A field that the kept edits do not hold stays, so it is no reason to ask again.
      e.screen().updateForm((f) => editState.setSetField(f, day, 's1', 'startTime', '20:30'));
      e.screen().restoreEdits();
      expect(e.form()).toMatchObject({ name: 'Mine', location: 'There', days: [{ sets: [{ startTime: '20:30' }] }] });
      expect(device.size).toBe(0);
    });

    it('shows the restored artist names, not the ones typed before', async () => {
      const { e } = await typeAgain();
      e.state.artistDrafts = { 'day:s1': ['Typed'] };
      e.screen().restoreEdits();
      expect(e.state.keptKind).toBeNull();
      expect(e.state.artistDrafts).toEqual({});
    });
  });

  it('still offers Reload, and guards the edits in the form, when Reload has no signal', async () => {
    const e = await editor();
    e.type({ location: 'There' });
    e.updateAdminFestival.mockImplementationOnce(refuse);
    await e.screen().handleSave();
    e.fetchAdminFestival.mockRejectedValueOnce(new Error('no signal'));
    await e.screen().reloadAfterStale();
    expect(e.form().location).toBe('There');
    expect(e.state).toMatchObject({ keptKind: 'stale', touched: true, banner: { text: "Couldn't refresh. What you see may be out of date." } });
  });

  it.each([['an admin', false], ['an organizer', true]])('offers %s the kept edits when the screen opens again', async (_, manage) => {
    const device = new Map<string, string>();
    const closed = await editor({ manage, device });
    closed.type({ location: 'There' });
    closed.updateAdminFestival.mockImplementationOnce(refuse);
    await closed.screen().handleSave();
    // The time of the kept edits decides nothing: they are offered also when it is the time of the saved version.
    const [key, raw] = [...device][0]!;
    device.set(key, JSON.stringify({ ...JSON.parse(raw), savedAt: 'v1' }));

    const open = await editor({ manage, device });
    await vi.waitFor(() => expect(open.state.keptKind).toBe('restore'));
    open.screen().restoreEdits();
    expect(open.form().location).toBe('There');
    expect(device.size).toBe(0);
  });
});
