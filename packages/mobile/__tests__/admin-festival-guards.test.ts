// Source-level guards for the admin festival screens (no RN renderer in mobile vitest).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import * as sharedUtils from '@festie/shared/utils';
import { MAP_SAVED_REFRESH_FAILED_MESSAGE } from '../components/admin/festival-map/zoneDrawing';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

describe('admin festival screens', () => {
  it.each(['app/admin/festival-edit.tsx', 'app/admin/festival-map.tsx'])(
    '%s holds header back, swipe and hardware back while edits are unsaved',
    (file) => {
      const src = read(file);
      // unsaved-guard-router.test.tsx runs the hook on the real router. The router has no beforeRemove event.
      expect(src).toMatch(/useLeaveGuard\((touched && formShown|dirty && mapShown)\)/);
      expect(src).not.toContain('beforeRemove');
      expect(src).toContain('visible={leaveGuard.asking}');
      expect(src).toContain('onCancel={leaveGuard.stay}');
      expect(src).toMatch(/gestureEnabled: !(touched|dirty)/);
      expect(src).toMatch(/leaveGuard\.allowLeave\(\);\s+(router|goBack)/);
    },
  );

  // Each part names a state that returns before the question is drawn. Held there, Back would do nothing.
  it('holds nothing in a state that shows no form', () => {
    expect(read('app/admin/festival-edit.tsx')).toContain('const formShown = allowed && !(manage && forbidden) && !loading && !loadError;');
    expect(read('app/admin/festival-map.tsx')).toContain('const mapShown = allowed && !loading && !forbidden && !(loadError && !detail);');
  });

  it('festival-edit shows errors in the scrolled banner slot, confirms removals and pins Save', () => {
    const src = read('app/admin/festival-edit.tsx');
    expect(src).toContain('setBanner(text ? { text, error: true } : null)');
    expect(src).not.toContain('{formError ?');
    expect(src).toContain('pendingRemove');
    expect(src).toContain('addSetReducer(f, dayId');
    expect(src.indexOf('Save stays on screen')).toBeGreaterThan(src.indexOf('</ScrollView>'));
  });

  it('festival-map maps save and upload errors and confirms the save', () => {
    const src = read('app/admin/festival-map.tsx');
    expect(src).not.toContain('err instanceof Error ? err.message');
    expect(src).toContain('mapErrorToUserMessage(err, "Couldn\'t save the map. Try again.")');
    expect(src).not.toContain('Alert.alert');
    expect(src).toContain("text: 'Map saved.'");
  });

  it('artist-suggestions shows a refresh-failed row when the list already has rows', () => {
    const src = read('app/admin/artist-suggestions.tsx');
    expect(src).toContain("Couldn't refresh the list.");
  });
});

describe('lineup import and map editor review fixes', () => {
  it('lineup-import maps errors, shares columnLetter and guards leaving mid-import', () => {
    const src = read('app/admin/lineup-import.tsx');
    expect(src).not.toContain('err instanceof Error ? err.message');
    expect(src).toContain('mapErrorToUserMessage');
    expect(src).not.toContain('const columnLetter');
    expect(src).toContain('useLeaveGuard(hasWork && allowed && !noAccess)');
    expect(src).toContain('visible={leaveGuard.asking}');
    expect(src).toContain('onConfirm={() => leaveGuard.discard(goBack)}');
    expect(src).toContain('hardwareBackPress');
    expect(src).toContain('new TextEncoder().encode(text).length');
    expect(src).toContain('announceForAccessibility');
  });

  it('festival-map sizes the map by screen share and types coordinates for every placement', () => {
    expect(read('components/admin/festival-map/styles.ts')).toContain("height: '38%'");
    expect(read('components/admin/festival-map/styles.ts')).toContain('borderColor: t.colors.border.input');
    expect(read('components/admin/festival-map/ZonesSection.tsx')).toContain('Add point by coordinates');
    expect(read('components/admin/festival-map/AmenitiesSection.tsx')).toContain('Place by coordinates');
    expect(read('components/admin/festival-map/SitePlanSection.tsx')).toContain('Add corner by coordinates');
    expect(read('components/admin/festival-map/SitePlanSection.tsx')).not.toContain('organiser');
  });
});

describe('map edits made while a save runs', () => {
  const src = read('app/admin/festival-map.tsx');
  const between = (from: string, to: string) => {
    const start = src.indexOf(from);
    const end = src.indexOf(to, start);
    expect(start, `marker not found: ${from}`).toBeGreaterThanOrEqual(0);
    expect(end, `marker not found: ${to}`).toBeGreaterThan(start);
    return src.slice(start, end);
  };

  type Row = Record<string, unknown>;
  type Handlers = {
    setVenue: (next: { latitude: number; longitude: number }) => void;
    updateStages: (updater: () => Row[]) => void;
    updateMapConfig: (updater: () => Row) => void;
    handleSave: () => Promise<void>;
  };

  const saved = (updatedAt: string) => ({
    id: 'f1',
    name: 'Fest',
    location: 'Orlando',
    updatedAt,
    latitude: 1,
    longitude: 1,
    mapConfig: { version: 1 },
    stages: [{ id: 'st1', name: 'Main', color: '#fff', latitude: null, longitude: null }],
  });

  /** Runs the screen's own edit, load and save code over one bag of state. Each `screen()` call is one render. */
  function mapScreen() {
    const code = [
      between('const setVenue = useCallback(', 'const [armed, setArmed]'),
      between('const load = useCallback(', 'useEffect('),
      between('const rebaseOnLatest = async', 'const goToFestivalEditor'),
    ].join('\n');
    const js = ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    const state: Row = {
      detail: saved('v1'),
      stages: saved('v1').stages,
      mapConfig: { version: 1 },
      venue: null,
      venueDirty: false,
      touched: false,
      notice: null,
    };
    const set = (key: string) => (next: unknown) => {
      state[key] = typeof next === 'function' ? next(state[key]) : next;
    };
    type Request = (url: string, body?: unknown) => Promise<unknown>;
    const api = { get: vi.fn<Request>(async () => saved('v2')), put: vi.fn<Request>(async () => undefined) };
    const edits = { current: 0 };
    const screen = () => {
      const scope: Row = {
        ...sharedUtils, ...state, api, edits, MAP_SAVED_REFRESH_FAILED_MESSAGE,
        editingId: 'f1', routeStageId: undefined, scope: 'admin', name: 'Fest', draftVertices: [], draftCorners: [], venueText: '', stageText: {},
        useCallback: (fn: unknown) => fn,
        isApiClientError: (err: { code?: string }) => err.code !== undefined,
        latest: { current: state }, setConflict: set('conflict'),
        mapErrorToUserMessage: (_err: unknown, text: string) => text,
        setDetail: set('detail'), setStages: set('stages'), setMapConfig: set('mapConfig'), setVenueState: set('venue'),
        setVenueDirty: set('venueDirty'), setTouched: set('touched'), setFormNotice: set('notice'),
        setFormError: (text: string | null) => set('notice')(text && { text }),
        setName: vi.fn(), setSaving: vi.fn(), setLoadError: vi.fn(), setForbidden: vi.fn(),
        setSiteplanUrl: vi.fn(), setSiteplanOpacity: vi.fn(),
      };
      const run = new Function(...Object.keys(scope), `${js}; return { setVenue, updateStages, updateMapConfig, handleSave };`);
      return run(...Object.values(scope)) as Handlers;
    };
    return { state, api, screen };
  }

  const moved = [{ id: 'st1', name: 'Main', color: '#fff', latitude: 5, longitude: 6 }];
  const editAll = (s: Handlers) => {
    s.updateStages(() => moved);
    s.updateMapConfig(() => ({ version: 1, edited: true }));
    s.setVenue({ latitude: 7, longitude: 8 });
  };

  it.each(['put', 'get'] as const)('keeps edits that land during the %s, and the next save sends them', async (step) => {
    const { state, api, screen } = mapScreen();
    api[step].mockImplementationOnce(async () => {
      editAll(screen());
      return saved('v2');
    });
    await screen().handleSave();
    expect(state).toMatchObject({ touched: true, venueDirty: true, stages: moved, venue: { latitude: 7, longitude: 8 } });
    expect(state.notice).toEqual({ text: 'Map saved.', ok: true });
    await screen().handleSave();
    expect(api.put.mock.calls[1]![1]).toMatchObject({
      expectedUpdatedAt: 'v2',
      stages: moved,
      mapConfig: { version: 1, edited: true },
      latitude: 7,
      longitude: 8,
    });
    expect(state).toMatchObject({ touched: false, venueDirty: false });
  });

  it.each([
    ['a stage edit', (s: Handlers) => s.updateStages(() => moved)],
    ['a map item edit', (s: Handlers) => s.updateMapConfig(() => ({ version: 1 }))],
    ['a venue edit', (s: Handlers) => s.setVenue({ latitude: 7, longitude: 8 })],
  ])('%s alone keeps the map unsaved', async (_name, edit) => {
    const { state, api, screen } = mapScreen();
    api.put.mockImplementationOnce(async () => edit(screen()));
    await screen().handleSave();
    expect(state.touched).toBe(true);
  });

  it('says when the map saved but only the refresh failed', async () => {
    const { state, api, screen } = mapScreen();
    editAll(screen());
    api.get.mockRejectedValueOnce(new Error('down'));
    await screen().handleSave();
    expect(state).toMatchObject({ touched: false, venueDirty: false, notice: { text: MAP_SAVED_REFRESH_FAILED_MESSAGE } });
  });

  it.each([
    ['the refresh would fail', async () => Promise.reject(new Error('down'))],
    ['a teammate saved right after it', async () => ({ ...saved('v3'), stages: [{ ...saved('v3').stages[0]!, name: 'Main 2' }] })],
  ])('the next save names the version this save wrote when %s', async (_, reload) => {
    const { state, api, screen } = mapScreen();
    editAll(screen());
    api.put.mockResolvedValueOnce({ updatedAt: 'v2' });
    api.get.mockImplementationOnce(reload);
    await screen().handleSave();
    expect(state).toMatchObject({ touched: false, notice: { text: 'Map saved.', ok: true } });
    await screen().handleSave();
    expect(api.put.mock.calls[1]![1]).toMatchObject({ expectedUpdatedAt: 'v2', stages: moved });
  });

  it('puts the edits on the festival someone else saved first, and the next save sends both', async () => {
    const { state, api, screen } = mapScreen();
    editAll(screen());
    api.put.mockRejectedValueOnce(Object.assign(new Error('changed'), { code: 'FESTIVAL_CHANGED' }));
    api.get.mockResolvedValueOnce({ ...saved('v9'), location: 'Tampa', stages: [{ ...saved('v9').stages[0]!, name: 'Main 2' }] });
    await screen().handleSave();
    expect(state).toMatchObject({ touched: true, notice: { text: sharedUtils.MAP_CONFLICT_COPY.kept } });
    await screen().handleSave();
    expect(api.put.mock.calls[1]![1]).toMatchObject({
      location: 'Tampa',
      expectedUpdatedAt: 'v9',
      stages: [{ name: 'Main 2', latitude: 5, longitude: 6 }],
      mapConfig: { version: 1, edited: true },
      latitude: 7,
    });
  });

  it('asks before it replaces a pin that the other person moved too', async () => {
    const { state, api, screen } = mapScreen();
    editAll(screen());
    api.put.mockRejectedValueOnce(Object.assign(new Error('changed'), { code: 'FESTIVAL_CHANGED' }));
    api.get.mockResolvedValueOnce({ ...saved('v9'), stages: [{ ...saved('v9').stages[0]!, latitude: 1, longitude: 2 }] });
    await screen().handleSave();
    expect(state.conflict).toMatchObject({ parts: ['the pin of Main'] });
    expect(state.detail).toMatchObject({ updatedAt: 'v1' });
  });

  it('keeps the map unsaved when the save fails', async () => {
    const { state, api, screen } = mapScreen();
    editAll(screen());
    api.put.mockRejectedValueOnce(new Error('down'));
    await screen().handleSave();
    expect(state).toMatchObject({ touched: true, venueDirty: true, notice: { text: "Couldn't save the map. Try again." } });
    expect(api.get).not.toHaveBeenCalled();
  });
});
