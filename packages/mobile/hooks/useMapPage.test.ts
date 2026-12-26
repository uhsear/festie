import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';
import type { FestivalMapConfig } from '@festie/shared/types';
import type { MapMarks } from '@festie/shared/utils/mapDock';

import { allowsLoad, useMapPage } from './useMapPage';

type Msg = { nativeEvent: { data: string } };
interface WebProps {
  source: { html: string };
  originWhitelist: string[];
  onMessage: (e: Msg) => void;
  onLoadStart: () => void;
  onError: () => void;
  onRenderProcessGone: () => void;
  onContentProcessDidTerminate: () => void;
  onShouldStartLoadWithRequest: (req: { url: string }) => boolean;
  ref: { current: unknown };
}

const react = await vi.hoisted(async () => (await import('../__tests__/mini-react')).miniReact());
const h = vi.hoisted(() => ({
  ui: { theme: 'stage', offlineMode: false },
  mode: { lowPowerMode: false },
  osLowPower: false,
  fontScale: 1,
  saved: false,
  cache: new Set<() => void>(),
  documents: [] as { savedArchive: { url: string } | null; exact: boolean }[],
  reads: [] as unknown[][],
}));
vi.mock('react', async (real) => ({ ...(await real<object>()), ...react.api }));
vi.mock('react-native', () => ({ useWindowDimensions: () => ({ width: 390, height: 844, fontScale: h.fontScale }) }));
vi.mock('react-native-webview', () => ({ WebView: 'WebView' }));
vi.mock('@festie/shared/stores', () => ({
  useUIStore: Object.assign((pick: (s: object) => unknown) => pick(h.ui), { getState: () => h.ui }),
  useFestivalModeStore: (pick: (s: object) => unknown) => pick(h.mode),
}));
vi.mock('./useTokens', () => ({ makeStyles: () => () => ({ web: {} }) }));
vi.mock('./useMapWarm', () => ({ useOsLowPower: () => h.osLowPower }));
vi.mock('../lib/mapDocument', () => ({
  buildMapPageHtml: (input: (typeof h.documents)[number]) => {
    h.documents.push(input);
    return `document ${h.documents.length}`;
  },
}));
vi.mock('../lib/basemapCache', () => ({
  basemapCacheFile: (url: string) => ({ uri: `file:///saved/${url.split('/').pop()}` }),
  basemapCacheInfo: (url: string | null) => ({ cached: !!url && h.saved }),
  ensureBasemapCached: async () => 'file:///saved/plan.webp',
  isBasemapRemoved: () => false,
  readArchiveRange: async (...args: unknown[]) => {
    h.reads.push(args);
    return { ok: true, data: 'AAAA' };
  },
  readCachedBase64: async () => 'UExBTg==',
  subscribeBasemapCache: (tell: () => void) => {
    h.cache.add(tell);
    return () => h.cache.delete(tell);
  },
}));

const ARCHIVE = 'https://festie.us/tiles/a.pmtiles';
const mapConfig: FestivalMapConfig = { version: 1, offlineBasemap: { pmtilesUrl: ARCHIVE } };
const MARKS = { stages: [], places: [], meets: [], friends: [], sos: [], self: null, plan: null } as unknown as MapMarks;
const HOME = { bounds: null, center: { latitude: 28.5, longitude: -81.4 } };
const COVERS = [{ l: 0, t: 0, r: 390, b: 100 }];

function open(more: Partial<Parameters<typeof useMapPage>[0]> = {}) {
  const map = react.mount(useMapPage, { mapConfig: null, marks: MARKS, home: HOME, covers: COVERS, zoomButtons: false, ...more });
  const sent: string[] = [];
  const web = () => {
    const element = map.now.canvas as ReactElement<WebProps>;
    // React 19 hands the ref on as a prop.
    element.props.ref.current = { injectJavaScript: (js: string) => sent.push(js) };
    return element;
  };
  const post = (message: object) => map.act(() => web().props.onMessage({ nativeEvent: { data: JSON.stringify(message) } }));
  const start = () => {
    web().props.onLoadStart();
    post({ type: 'ready' });
    post({ type: 'drawn' });
  };
  const calls = () => sent.splice(0).map((js) => /__festie\.(\w+)\((.*)\); true;$/s.exec(js)!.slice(1));
  return { map, web, post, start, calls, sent };
}

beforeEach(() => {
  vi.useFakeTimers({ now: 5_000_000 });
  h.cache.clear();
  h.documents.length = 0;
  h.reads.length = 0;
  Object.assign(h, { osLowPower: false, fontScale: 1, saved: false });
  Object.assign(h.ui, { theme: 'stage', offlineMode: false });
  h.mode.lowPowerMode = false;
});
afterEach(() => vi.useRealTimers());

describe('where the map may load from', () => {
  it('is only the document and the hosts of this festival, and never a file', () => {
    const own = ['festie.us'];
    for (const url of ['about:blank', 'data:text/html,x', 'blob:null/1', 'https://tiles.openfreemap.org/a', 'https://festie.us/a']) {
      expect(allowsLoad(url, own), url).toBe(true);
    }
    for (const url of ['file:///etc/passwd', 'https://evil.example/a', 'https://festie.us.evil.example/', 'http://', '', 'javascript:alert(1)']) {
      expect(allowsLoad(url, own), url).toBe(false);
    }
    expect(allowsLoad('https://festie.us/a', [])).toBe(false);
  });

  it('opens the host of the archive only while it is read from there', () => {
    expect(open({ mapConfig }).web().props.originWhitelist).toContain('https://festie.us');
    h.saved = true;
    expect(open({ mapConfig }).web().props.originWhitelist).not.toContain('https://festie.us');
  });
});

describe('what the page hears', () => {
  it('all of it once, and then only what changed', () => {
    const { map, start, calls } = open();
    expect(map.now.phase).toBe('loading');
    start();
    expect(map.now.phase).toBe('ready');
    const [first, ...rest] = calls();
    expect(first![0]).toBe('start');
    expect(JSON.parse(first![1]!)).toMatchObject({ home: HOME, covers: COVERS, theme: 'stage', textScale: 1 });
    expect(rest.map(([name]) => name)).toEqual(['lowPower', 'zoomButtons']);

    map.update({ marks: { ...MARKS }, covers: [...COVERS] });
    expect(calls()).toEqual([]);
    map.update({ marks: { ...MARKS, self: { latitude: 1, longitude: 2 } } as MapMarks });
    expect(calls()).toEqual([['set', '{"self":{"latitude":1,"longitude":2}}, undefined']]);
    map.update({ covers: [] });
    expect(calls()).toEqual([['set', '{}, []']]);
  });

  it('theme, text size, Low Power and the return of the signal', () => {
    const { map, start, calls } = open();
    start();
    calls();
    Object.assign(h.ui, { theme: 'daylight' });
    h.fontScale = 2;
    map.update();
    expect(calls()).toEqual([['setLook', '"daylight", 2']]);
    h.osLowPower = true;
    map.update();
    expect(calls()).toEqual([['lowPower', 'true']]);
    h.ui.offlineMode = true;
    map.update();
    h.ui.offlineMode = false;
    map.update();
    expect(calls()).toEqual([['retry', '']]);
  });

  it('answers a read of the saved map with the same id and nonce', async () => {
    h.saved = true;
    const { start, post, sent } = open({ mapConfig });
    start();
    sent.length = 0;
    post({ type: 'archive-range', id: 7, nonce: 'abc', offset: 10, length: 20 });
    await vi.advanceTimersByTimeAsync(0);
    expect(h.reads).toEqual([[ARCHIVE, 10, 20]]);
    expect(sent).toEqual([expect.stringContaining('__festieArchiveChunk(7, "abc", {"ok":true')]);
  });

  it('ignores a message that it does not know', () => {
    const onPick = vi.fn();
    const { post, start } = open({ onPick });
    start();
    post({ type: 'pick', ids: [], kind: 'face' });
    post({ type: 'pick', ids: ['peer:u1'], kind: 3 });
    post({ type: 'nonsense' });
    expect(onPick).not.toHaveBeenCalled();
    post({ type: 'pick', ids: ['peer:u1'], kind: 'face' });
    expect(onPick).toHaveBeenCalledWith(['peer:u1'], 'face');
  });
});

describe('a map that does not load', () => {
  it.each(['onError', 'onRenderProcessGone', 'onContentProcessDidTerminate'] as const)('%s: one new start by itself, then the words', (event) => {
    const { map, web, start } = open();
    start();
    const { key } = web();
    map.act(() => web().props[event]());
    expect([map.now.phase, web().key === key]).toEqual(['loading', false]);
    const second = web().key;
    map.act(() => web().props[event]());
    expect([map.now.phase, web().key]).toEqual(['failed', second]);
    map.act((now) => now.retry());
    expect([map.now.phase, web().key === second]).toEqual(['loading', false]);
  });

  it('gives up on a page that stays silent', () => {
    const { map, web } = open();
    for (let i = 0; i < 2; i++) {
      web().props.onLoadStart();
      vi.advanceTimersByTime(60_000);
      map.update();
    }
    expect(map.now.phase).toBe('failed');
  });

  it('believes a page that has no map, and keeps a map on which one call failed', () => {
    const { map, web, post } = open();
    const { key } = web();
    post({ type: 'error', reason: 'call' });
    expect(web().key).toBe(key);
    post({ type: 'error', reason: 'no-maplibre' });
    expect(web().key).not.toBe(key);
    post({ type: 'error', reason: 'no-maplibre' });
    expect(map.now.phase).toBe('failed');
  });

  it('gives a new page all marks again', () => {
    const { map, web, start, calls } = open();
    start();
    calls();
    map.act(() => web().props.onError());
    start();
    expect(calls()[0]![0]).toBe('start');
  });
});

describe('the saved map', () => {
  it('is read when it is there, and comes in later only when the streets need it', () => {
    const { map, post, start } = open({ mapConfig });
    start();
    expect(h.documents).toEqual([expect.objectContaining({ savedArchive: null, exact: false })]);
    // Saved while the map is open: a new document would lose the view, so nothing changes yet.
    h.saved = true;
    map.act(() => h.cache.forEach((tell) => tell()));
    expect(h.documents).toHaveLength(1);
    post({ type: 'streets', on: false });
    expect(map.now.streets).toBe(false);
    expect(h.documents.at(-1)).toMatchObject({ savedArchive: { url: 'file:///saved/a.pmtiles' } });
    expect(h.documents).toHaveLength(2);
  });

  it('goes away when the phone cleared it', () => {
    h.saved = true;
    const { map } = open({ mapConfig });
    expect(h.documents.at(-1)!.savedArchive).not.toBeNull();
    h.saved = false;
    map.act(() => h.cache.forEach((tell) => tell()));
    expect(h.documents.at(-1)!.savedArchive).toBeNull();
  });

  it('brings the saved picture of a drawn plan when the signal is gone', async () => {
    const plan = { url: 'https://cdn.example.org/plan.webp' };
    const corners = [[-81.41, 28.54], [-81.39, 28.54], [-81.39, 28.53], [-81.41, 28.53]] as [number, number][];
    const { map, start, calls } = open({
      mapConfig: { siteplan: { imageUrl: plan.url, corners, opacity: 0.8 } } as never,
      marks: { ...MARKS, plan } as unknown as MapMarks,
    });
    start();
    calls();
    h.ui.offlineMode = true;
    map.update();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls()).toEqual([['set', '{"plan":{"url":"data:image/webp;base64,UExBTg=="}}, undefined']]);
  });
});
