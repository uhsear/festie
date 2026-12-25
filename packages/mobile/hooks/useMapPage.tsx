import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactElement } from 'react';
import { useWindowDimensions } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import type { ShouldStartLoadRequest } from 'react-native-webview/lib/WebViewTypes';
import type { MapHome } from '@festie/shared/map/mapPage';
import { useFestivalModeStore, useUIStore } from '@festie/shared/stores';
import type { FestivalMapConfig } from '@festie/shared/types';
import { OPENFREEMAP_HOST, extractSiteplan, hasOfflineBasemap, pmtilesHost, type Coord } from '@festie/shared/utils';
import type { MapMarks } from '@festie/shared/utils/mapDock';
import type { Box } from '@festie/shared/utils/mapLayout';
import {
  basemapCacheFile,
  basemapCacheInfo,
  ensureBasemapCached,
  isBasemapRemoved,
  readArchiveRange,
  readCachedBase64,
  subscribeBasemapCache,
} from '../lib/basemapCache';
import { buildMapPageHtml } from '../lib/mapDocument';
import { initialRecovery, loadTimeoutMs, reduceRecovery, type RecoveryEvent } from '../lib/mapLoadRecovery';
import { isAllowedMapHost, mapPageScript, readMapPageMessage, type MapPageCalls } from '../lib/webviewBridge';
import { makeStyles } from './useTokens';
import { useOsLowPower } from './useMapWarm';

/** One loaded document. A new document is a new object, so an effect that lists it says its part again. */
export interface PhoneMapPage {
  call: <Name extends keyof MapPageCalls>(name: Name, ...args: Parameters<MapPageCalls[Name]>) => void;
  /** The organizer's calls, which are not part of the shared page. */
  run: (script: string) => void;
}

interface MapPageInput {
  mapConfig: FestivalMapConfig | null | undefined;
  marks: MapMarks;
  home: MapHome;
  /** What lies over the map, in px of it. */
  covers: readonly Box[];
  /** Buttons to zoom without a pinch. */
  zoomButtons: boolean;
  onPick?: (ids: string[], kind: string) => void;
  onEmpty?: () => void;
  onAway?: (away: boolean) => void;
  /** The tap that places something. */
  onPlace?: (at: Coord) => void;
}

/** Default deny: the document itself, and the hosts this festival's map needs. A `file://` address never loads. */
export function allowsLoad(url: string, hosts: string[]): boolean {
  if (/^(about|data|blob):/.test(url)) return true;
  if (url.startsWith('file://')) return false;
  try {
    return isAllowedMapHost(new URL(url).hostname, hosts);
  } catch {
    return false;
  }
}

/**
 * The shared map page in its WebView: it loads the document, answers its reads of the saved map, keeps it in step with
 * the marks, and starts it again after a failure. Use one hook for one festival (`key` on the caller).
 */
export function useMapPage(input: MapPageInput) {
  const { mapConfig, marks, home, covers, zoomButtons } = input;
  const styles = useStyles();
  const theme = useUIStore((s) => s.theme);
  const offline = useUIStore((s) => s.offlineMode);
  const { fontScale: textScale } = useWindowDimensions();
  const festivalLowPower = useFestivalModeStore((s) => s.lowPowerMode);
  const lowPower = useOsLowPower() || festivalLowPower;

  const web = useRef<WebView<object>>(null);
  const [page, setPage] = useState<PhoneMapPage | null>(null);
  const [streets, setStreets] = useState(true);
  const { phase, webKey, apply, onLoadStart } = useRecovery();

  const archiveUrl = hasOfflineBasemap(mapConfig) ? mapConfig.offlineBasemap.pmtilesUrl : null;
  const needsSaved = offline || !streets;
  const savedUrl = useSavedArchive(archiveUrl, needsSaved);
  const planUrl = extractSiteplan(mapConfig)?.imageUrl ?? null;
  const planData = useSavedPlan(planUrl, needsSaved);
  const { html, hosts, originWhitelist } = useDocument(mapConfig, savedUrl, planUrl);
  const source = useMemo(() => ({ html }), [html]);

  const shown = useMemo(
    () => (marks.plan && planData ? { ...marks, plan: { ...marks.plan, url: planData } } : marks),
    [marks, planData],
  );
  /** What the document has, as JSON for each part, so only a change crosses the bridge. */
  const sent = useRef<Record<string, string>>({});
  const look = useRef('');

  const failed = () => apply({ type: 'failure', now: Date.now() });
  const start = () => {
    const run = (script: string) => web.current?.injectJavaScript(script);
    const next: PhoneMapPage = { run, call: (name, ...args) => run(mapPageScript(name, ...args)) };
    next.call('start', { marks: shown, home, covers: [...covers], theme, textScale });
    sent.current = Object.fromEntries(Object.entries({ ...shown, covers }).map(([key, part]) => [key, JSON.stringify(part)]));
    look.current = `${theme} ${textScale}`;
    setStreets(true);
    input.onAway?.(false);
    setPage(next);
  };
  const answerRead = async ({ id, nonce, offset, length }: { id: number; nonce: string; offset: number; length: number }) => {
    const chunk = await readArchiveRange(savedUrl, offset, length);
    web.current?.injectJavaScript(
      `window.__festieArchiveChunk && window.__festieArchiveChunk(${id}, "${nonce}", ${JSON.stringify(chunk)}); true;`,
    );
  };
  const onMessage = (event: WebViewMessageEvent) => {
    const message = readMapPageMessage(event.nativeEvent.data);
    switch (message?.type) {
      case 'ready':
        return start();
      case 'drawn':
        return apply({ type: 'ready', now: Date.now() });
      case 'streets':
        return setStreets(message.on);
      case 'away':
        return input.onAway?.(message.away);
      case 'pick':
        return input.onPick?.(message.ids, message.kind);
      case 'empty':
        return input.onEmpty?.();
      case 'map-longpress':
        return input.onPlace?.({ latitude: message.latitude, longitude: message.longitude });
      case 'archive-range':
        return void answerRead(message);
      case 'error':
        return message.fatal ? failed() : undefined;
    }
  };

  useEffect(() => {
    if (!page) return;
    const change: Record<string, unknown> = {};
    for (const [key, part] of Object.entries({ ...shown, covers })) {
      const json = JSON.stringify(part);
      if (sent.current[key] === json) continue;
      sent.current[key] = json;
      change[key] = part;
    }
    const { covers: moved, ...changed } = change;
    if (Object.keys(change).length) page.call('set', changed as Partial<MapMarks>, moved as Box[] | undefined);
  }, [page, shown, covers]);
  useEffect(() => {
    const next = `${theme} ${textScale}`;
    if (!page || look.current === next) return;
    look.current = next;
    page.call('setLook', theme, textScale);
  }, [page, theme, textScale]);
  useEffect(() => {
    page?.call('lowPower', lowPower);
  }, [page, lowPower]);
  useEffect(() => {
    page?.call('zoomButtons', zoomButtons);
  }, [page, zoomButtons]);

  // The page cannot see that the signal is back, so it would wait for its own next try.
  const wasOffline = useRef(offline);
  useEffect(() => {
    if (wasOffline.current && !offline) page?.call('retry');
    wasOffline.current = offline;
  }, [page, offline]);

  const canvas: ReactElement = (
    <WebView<object>
      key={webKey}
      ref={web}
      // Default deny: the document is inline and only its own hosts may load, so a payload cannot send the WebView off to
      // another place. The content policy in the document says the same.
      originWhitelist={originWhitelist}
      onShouldStartLoadWithRequest={({ url }: ShouldStartLoadRequest) => allowsLoad(url || '', hosts)}
      source={source}
      style={styles.web}
      onMessage={onMessage}
      onLoadStart={onLoadStart}
      onError={failed}
      onHttpError={failed}
      // The system took the page away, and no message will come.
      onRenderProcessGone={failed}
      onContentProcessDidTerminate={failed}
      javaScriptEnabled
      domStorageEnabled
      startInLoadingState={false}
    />
  );
  return { canvas, page, phase, streets, retry: () => apply({ type: 'retry' }) };
}

type Phase = 'loading' | 'ready' | 'failed';

/** The load window and what follows a failure: lib/mapLoadRecovery.ts holds the rules. */
function useRecovery() {
  const [phase, setPhase] = useState<Phase>('loading');
  const [webKey, setWebKey] = useState(0);
  const state = useRef(initialRecovery);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const apply = useCallback((event: RecoveryEvent) => {
    const next = reduceRecovery(state.current, event);
    const { action } = next;
    state.current = next.state;
    if (event.type === 'ready') {
      clearTimeout(timer.current);
      if (!next.state.fellBack) setPhase('ready');
    }
    if (action === 'none') return;
    clearTimeout(timer.current);
    setPhase(action === 'fallback' ? 'failed' : 'loading');
    // A new WebView, because the old one has lost its page or never had one.
    if (action !== 'fallback') setWebKey((key) => key + 1);
  }, []);
  const onLoadStart = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => apply({ type: 'timeout', now: Date.now(), loading: true }), loadTimeoutMs(state.current));
  }, [apply]);
  useEffect(() => () => clearTimeout(timer.current), []);
  return { phase, webKey, apply, onLoadStart };
}

/**
 * The address of the saved map while the document reads it, else null. A map that is saved while this one is open comes in
 * only when the streets need it, because a new document loses the view.
 */
function useSavedArchive(url: string | null, needed: boolean): string | null {
  // The system may also clear the saved map.
  const saved = useSyncExternalStore(subscribeBasemapCache, () => basemapCacheInfo(url).cached);
  const [used, setUsed] = useState(saved);
  const use = saved && (used || needed);
  if (use !== used) setUsed(use);
  return use ? url : null;
}

/** The saved picture of the drawn plan as a `data:` address, once it is needed. */
function useSavedPlan(url: string | null, needed: boolean): string | null {
  const [plan, setPlan] = useState<{ url: string; data: string } | null>(null);
  const has = plan?.url === url;
  useEffect(() => {
    if (!url || !needed || has || isBasemapRemoved(url)) return;
    let live = true;
    void ensureBasemapCached(url).then(async (uri) => {
      const base64 = uri ? await readCachedBase64(url) : null;
      const mime = /\.png$/i.test(url) ? 'image/png' : /\.jpe?g$/i.test(url) ? 'image/jpeg' : 'image/webp';
      if (live && base64) setPlan({ url, data: `data:${mime};base64,${base64}` });
    });
    return () => {
      live = false;
    };
  }, [url, needed, has]);
  return plan && has ? plan.data : null;
}

/** The document holds no names and no positions: they go in through the bridge. It is made again only for another ground. */
function useDocument(mapConfig: FestivalMapConfig | null | undefined, savedUrl: string | null, planUrl: string | null) {
  const attribution = mapConfig?.offlineBasemap?.attribution;
  const archiveHost = savedUrl ? null : pmtilesHost(mapConfig);
  const planHost = planUrl ? new URL(planUrl).hostname : null;
  const archiveUrl = hasOfflineBasemap(mapConfig) ? mapConfig.offlineBasemap.pmtilesUrl : null;
  const html = useMemo(
    () =>
      buildMapPageHtml({
        mapConfig: mapConfig ?? null,
        savedArchive: savedUrl ? { url: basemapCacheFile(savedUrl).uri } : null,
        // The organizer's editor puts every pin on its exact point. This map may move marks apart.
        exact: false,
        openingTheme: useUIStore.getState().theme,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new document loses the view, so only what it holds makes one
    [archiveUrl, attribution, savedUrl, planHost],
  );
  const hosts = useMemo(() => [archiveHost, planHost].filter((host): host is string => !!host), [archiveHost, planHost]);
  const originWhitelist = useMemo(() => ['about:', ...[OPENFREEMAP_HOST, ...hosts].map((host) => `https://${host}`)], [hosts]);
  return { html, hosts, originWhitelist };
}

const useStyles = makeStyles((t) => ({
  web: { flex: 1, backgroundColor: t.colors.bg.primary },
}));
