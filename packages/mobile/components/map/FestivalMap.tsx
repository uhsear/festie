import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  BackHandler,
  Linking,
  Platform,
  View,
  findNodeHandle,
  useWindowDimensions,
  type HostInstance,
  type LayoutChangeEvent,
} from 'react-native';
import { router, useFocusEffect, useIsFocused, type Href } from 'expo-router';
import { LINE_COPY, MAP_NOTE } from '@festie/shared/constants/mapCopy';
import { useFestivalEnded } from '@festie/shared/hooks';
import { useGoneCard } from '@festie/shared/hooks/useGoneCard';
import { useFestivalModeStore, useLiveLocationStore, useUIStore } from '@festie/shared/stores';
import { iconButton } from '@festie/shared/tokens';
import type { CrewMeetingPoint, Festival, PeerLocation, SosEntry, Stage } from '@festie/shared/types';
import { MAP_COPY, farNoticeDistanceM, type Coord, type MapPlace } from '@festie/shared/utils';
import { guideKey } from '@festie/shared/utils/guideTargets';
import { viewForPick, type DockAction, type MapDockModel, type MapView } from '@festie/shared/utils/mapDock';
import type { Box } from '@festie/shared/utils/mapLayout';
import { locateFits, mapHome } from '@festie/shared/utils/mapOwner';
import { useAnnounceIos } from '../../hooks/useAnnounce';
import { useHaptics } from '../../hooks/useHaptics';
import { useMapHeading, useMapLocation } from '../../hooks/useMapLocation';
import { useMapModel } from '../../hooks/useMapModel';
import { useMapPage, type PhoneMapPage } from '../../hooks/useMapPage';
import { makeStyles } from '../../hooks/useTokens';
import { CREW_MEET_HREF } from '../../lib/dayOfRoutes';
import { guideHref } from '../../lib/guideRoute';
import Button from '../Button';
import EmptyState from '../EmptyState';
import Sign from '../Sign';
import { SOS_CLEARANCE, SOS_CONTROL_SIZE, useScreenReaderEnabled } from '../SosControl';
import MapDock from './MapDock';
import MapHeader from './MapHeader';
import { LocateButton, MapNote, MapState } from './MapOverlay';

interface FestivalMapProps {
  festival: Festival & { stages: Stage[] };
  /** Null for a guest and for a person without a crew at this festival. */
  crewId: string | null;
  /** An archived festival. */
  readOnly: boolean;
  meetingPoints: CrewMeetingPoint[];
  /** Live positions. Whoever is not in it is not on the map. */
  peers: PeerLocation[];
  sosList: SosEntry[];
  /** "Add crew": opens the crew tab, or the lineup when the crew is at another festival. */
  onAddCrew: () => void;
  /** Starts a meeting point. Omit it for guests and after the festival. */
  onSetMeetingPoint?: (place: MapPlace) => void;
  /** Starts a meeting point where the person tapped. */
  onMapPress?: (at: Coord) => void;
  /** A stage to open on arrival. */
  focusStage: string | null;
  onFocusHandled: () => void;
  /** The space of a tab bar that lies over the screen. */
  tabBarInset: number;
  /** The round SOS button. It lies over the end of the dock, or in the corner beside a panel. */
  sos: ReactNode;
}

const REST: MapView = { kind: 'rest' };
/** The buttons over the map stand this far above the dock, and a panel this far from the edges. */
const GAP = 12;
const CREDIT = 26;
const LOCATE_ZOOM = 17.2;
const SOS_ZOOM = 16;
/** After a tap on "Where am I?" the position may use the precise, hungry way for this long. */
const PRECISE_MS = 30_000;
const PLACING_SPOKEN = `${LINE_COPY.placingHow}. Or open a stage or a place to meet there.`;

/** The festival map of the crew: the shared map, its one dock, and the one place that holds what is open. */
export default function FestivalMap(props: FestivalMapProps) {
  const { festival, crewId, readOnly, meetingPoints, peers, sosList, tabBarInset } = props;
  const s = useStyles();
  const haptics = useHaptics();
  const [view, setView] = useState<MapView>(REST);
  const [asked, setAsked] = useState(false);
  const [precise, setPrecise] = useState(false);
  const [away, setAway] = useState(false);
  const closeDock = useCallback(() => setView(REST), []);

  const over = useFestivalEnded();
  const wantsCard = view.kind !== 'rest' && view.kind !== 'list';
  const location = useMapLocation({ auto: !over, precise: wantsCard || precise });
  const { model, input, sosInDock, saveMap } = useMapModel({ festival, crewId, readOnly, meetingPoints, peers, sosList, view, location, asked });
  const { marks, shape } = model;
  const open = model.view.kind !== 'rest' && model.view.kind !== 'list';
  const listOver = model.view.kind === 'list' && shape.form !== 'panel';
  const home = mapHome(model);

  const focused = useIsFocused();
  useGoneCard({
    view,
    model,
    input,
    crewId,
    // Over another screen the word would be about a map that nobody sees, and the guide says it itself.
    say: (title) => {
      if (focused) useUIStore.getState().showToast(title);
    },
    close: closeDock,
  });

  const { fix } = location;
  const far = !!fix && farNoticeDistanceM(fix, model.home, fix.accuracyM) !== null;
  const layout = useOverlays(model, tabBarInset, sosInDock);
  const locateShows = !over && !far && !marks.venue && !listOver && (!!marks.self || !open) && layout.locateFits(open);
  const placing = usePlacing(model.view.kind === 'placing', props.onMapPress, marks.self, closeDock);
  const homeShows = away && !open && !listOver;
  const { covers, credit, onSize, onHeader, onDock, onNote, onLocate } = layout;

  const pickedRef = useRef<string | null>(null);
  const { canvas, page, phase, streets, retry } = useMapPage({
    mapConfig: festival.mapConfig,
    marks,
    home: home ?? model.home,
    covers: covers(locateShows),
    zoomButtons: useScreenReaderEnabled(),
    onAway: setAway,
    onPick: (ids, kind) => {
      const next = viewForPick(ids, kind);
      if (!next) return;
      if (kind === 'face' || kind === 'sos') haptics.tap();
      pickedRef.current = ids[0] ?? null;
      setView(next);
    },
    onEmpty: closeDock,
    onPlace: placing.here,
  });
  const ready = phase === 'ready' && !!home;
  const screen = useFocusReturn(open, page, pickedRef);
  useCamera(ready ? page : null, model, home ?? model.home, open);
  usePlacingTaps(page, model.view.kind === 'placing');
  const { x, y } = credit;
  useEffect(() => {
    page?.call('credit', listOver ? null : { x, y });
  }, [page, listOver, x, y]);
  useCompass(page, location.geoState === 'on' && !!marks.self);
  useBack(model.view.kind !== 'rest', closeDock);
  useStageFromLink(props, setView);

  const ask = () => {
    setAsked(true);
    setPrecise(true);
    location.locate();
  };
  useEffect(() => {
    if (!precise) return;
    const id = setTimeout(() => setPrecise(false), PRECISE_MS);
    return () => clearTimeout(id);
  }, [precise]);
  const showSelf = useShowSelf(page, marks.self, far ? model.home : null, location.geoState);

  const act = (action: DockAction) => {
    pickedRef.current = null;
    switch (action.do) {
      case 'view':
        return setView(action.view);
      case 'set':
        return router.push(`/set/${action.setId}`);
      case 'guide':
        // By its name and not its point: the caller of an SOS can walk on before the guide opens.
        return router.push(guideHref(guideKey(action.target.id)) as Href);
      case 'directions':
        return openDirections(action.coord);
      case 'meet-here':
        return props.onSetMeetingPoint?.(action.place);
      case 'use-my-spot':
        if (!marks.self) ask();
        return placing.mySpot();
      case 'locate':
        return ask();
      case 'open-settings':
        return location.openSettings();
      case 'share-spot':
        return router.navigate(CREW_MEET_HREF);
      case 'stop-sharing':
        return useLiveLocationStore.getState().endShare('user');
      case 'sign-in':
        return router.navigate('/(auth)/login');
      case 'add-crew':
        return props.onAddCrew();
      case 'wrap':
        return router.push('/wrap');
      case 'save-map':
        return saveMap();
      case 'call-911':
        return void Linking.openURL('tel:911').catch((err: unknown) => console.warn('FestivalMap call', err));
      // The dock sends it itself, because the row shows how it went.
      case 'nudge':
        return;
    }
  };

  const note = !ready ? null : homeShows ? 'home' : !streets && !listOver ? 'streets' : null;
  if (!note) layout.dropNote();
  useAnnounceIos(home && phase === 'loading' ? MAP_COPY.loading : null);
  useAnnounceIos(note === 'streets' ? MAP_NOTE.streetsNeedSignal : null);

  return (
    <View ref={screen} collapsable={false} style={s.screen} onLayout={onSize}>
      {home && phase !== 'failed' ? canvas : null}
      {home ? <MapState phase={phase} onRetry={retry} top={layout.top} bottom={layout.dockTop} /> : null}
      {home ? null : (
        <View style={[s.unmapped, { paddingTop: layout.top, paddingBottom: layout.dockTop }]}>
          <EmptyState illustration="map" title={MAP_COPY.unmappedTitle} message={MAP_COPY.organizersAddStages} />
        </View>
      )}
      {ready && locateShows ? (
        <View style={[s.locate, { bottom: layout.locateLow }]} onLayout={onLocate}>
          {/* A phone has no room for a note beside the button with words. */}
          {marks.self || (note && shape.form !== 'panel') ? (
            <LocateButton located={!!marks.self} onPress={() => { if (marks.self) showSelf.now(); else showSelf.soon(); ask(); }} />
          ) : (
            <Button
              testID="map-locate"
              variant="quiet"
              floating
              icon={(size, color) => <Sign name="locate-fixed" size={size} color={color} />}
              label={MAP_NOTE.whereAmI}
              loading={showSelf.waiting && location.geoState === 'locating'}
              onPress={() => { showSelf.soon(); ask(); }}
            />
          )}
        </View>
      ) : null}
      {note ? (
        <View testID="map-note" style={[s.note, { bottom: layout.low, left: layout.noteLeft, maxWidth: layout.noteWidth }]} onLayout={onNote}>
          {note === 'home' ? (
            <Button testID="map-show-festival" variant="quiet" floating label={MAP_NOTE.showFestival} onPress={() => page?.call('goHome', home ?? model.home)} />
          ) : (
            <MapNote>{MAP_NOTE.streetsNeedSignal}</MapNote>
          )}
        </View>
      ) : null}
      <MapHeader
        name={festival.name}
        sharing={model.sharing}
        shape={shape}
        listOpen={model.view.kind === 'list'}
        onList={() => act({ do: 'view', view: model.view.kind === 'list' ? REST : { kind: 'list' } })}
        onHeight={onHeader}
      />
      <MapDock
        model={model}
        crewId={crewId}
        sos={sosInDock}
        room={layout.room}
        bottomInset={tabBarInset}
        onAct={act}
        onClose={closeDock}
        onHeight={onDock}
      />
      {props.sos}
    </View>
  );
}

function openDirections({ latitude, longitude }: Coord) {
  const to = `${latitude},${longitude}`;
  // Android asks which maps app; iOS has one.
  const url = Platform.OS === 'ios' ? `https://maps.apple.com/?daddr=${to}` : `geo:0,0?q=${to}`;
  Linking.openURL(url).catch(() =>
    Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${to}`).catch((err: unknown) => console.warn('FestivalMap directions', err)),
  );
}

/** What lies over the map, in px of it, so no mark and no camera view ends under it. */
function useOverlays({ shape }: MapDockModel, bottomInset: number, sos: boolean) {
  const screen = useWindowDimensions();
  const [size, setSize] = useState({ width: screen.width, height: screen.height });
  const [top, setTop] = useState(0);
  const [dock, setDock] = useState(0);
  const [note, setNote] = useState({ width: 0, height: 0 });
  const [locateSize, setLocateSize] = useState<{ width: number; height: number }>({ width: iconButton.floating, height: iconButton.floating });
  const { width, height } = size;
  const panel = shape.panelWidth !== null;
  const panelRight = GAP + (shape.panelWidth ?? 0);
  const dockTop = bottomInset + (panel ? GAP : 0) + dock;
  // Beside a panel the SOS button stands alone in the corner, and the others stay above it.
  const low = panel ? bottomInset + GAP : dockTop + GAP;
  const locateLow = panel && sos ? bottomInset + SOS_CLEARANCE + 2 * 8 : low;
  const credit = panel ? { x: panelRight + 16, y: bottomInset + GAP } : { x: 14, y: dockTop + 14 };
  const noteLeft = credit.x + CREDIT + GAP;
  /** From the lower left corner, as the styles have it. */
  const box = (l: number, bottom: number, w: number, h: number): Box => ({ l, t: height - bottom - h, r: l + w, b: height - bottom });
  const covers = (locate: boolean): Box[] => [
    panel ? { l: GAP, t: 0, r: panelRight, b: top } : { l: 0, t: 0, r: width, b: top },
    panel ? box(GAP, bottomInset + GAP, shape.panelWidth ?? 0, dock) : { l: 0, t: height - dockTop, r: width, b: height },
    box(credit.x, credit.y, CREDIT, CREDIT),
    ...(locate ? [box(width - 16 - locateSize.width, locateLow, locateSize.width, locateSize.height)] : []),
    ...(note.width ? [box(noteLeft, low, note.width, note.height)] : []),
    ...(panel && sos ? [box(width - 16 - SOS_CONTROL_SIZE, bottomInset + 8, SOS_CONTROL_SIZE, SOS_CONTROL_SIZE)] : []),
  ];
  const measure = (set: (next: { width: number; height: number }) => void) => ({ nativeEvent: { layout } }: LayoutChangeEvent) =>
    set({ width: layout.width, height: layout.height });
  return {
    covers, credit, dockTop, low, locateLow, noteLeft, top,
    /** Up to the round button at the right edge. */
    noteWidth: width - noteLeft - 16 - iconButton.floating - GAP,
    room: height - top - bottomInset,
    locateFits: (open: boolean) => locateFits(height - locateLow - top, locateSize.height, open),
    /** The note went away, and a view that leaves reports no size. */
    dropNote: () => {
      if (note.width) setNote({ width: 0, height: 0 });
    },
    onSize: measure(setSize), onNote: measure(setNote), onLocate: measure(setLocateSize), onHeader: setTop, onDock: setDock,
  };
}

/** The camera follows what is open, and goes back to where the person was. A new SOS brings itself into view once. */
function useCamera(page: PhoneMapPage | null, model: MapDockModel, home: MapDockModel['home'], open: boolean) {
  const { frame, marks, view } = model;
  const viewKey = JSON.stringify(view);
  const located = marks.self !== null;
  const latest = useRef({ frame, home });
  useEffect(() => {
    latest.current = { frame, home };
  }, [frame, home]);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (!page) return;
    if (open) {
      if (!wasOpen.current) page.call('keepView');
      // A meeting point is placed from the whole festival, as it is now.
      if (latest.current.frame === 'home') page.call('goHome', latest.current.home, true);
      else page.call('show', latest.current.frame, true);
    } else if (wasOpen.current) {
      page.call('back');
    }
    wasOpen.current = open;
  }, [page, viewKey, open, located]);

  const { sos } = marks;
  const framed = useRef<{ page: PhoneMapPage | null; ids: Set<string> }>({ page: null, ids: new Set() });
  useEffect(() => {
    if (!page) return;
    // A call that ended and comes again is a new call, and a new document has shown none.
    const before = framed.current.page === page ? framed.current.ids : new Set<string>();
    const ids = new Set(sos.map((call) => call.id).filter((id) => before.has(id)));
    framed.current = { page, ids };
    if (open) return;
    const [first] = sos.filter((call) => !call.own && !ids.has(call.id));
    if (first) page.call('show', { points: [first], maxZoom: SOS_ZOOM });
    for (const call of sos) ids.add(call.id);
  }, [page, sos, open]);
}

/** While a place is chosen, the next tap on the map is that place and opens no card. */
function usePlacingTaps(page: PhoneMapPage | null, placing: boolean) {
  useEffect(() => {
    page?.run(`window.__festieSetPlacement && window.__festieSetPlacement(${placing}); true;`);
  }, [page, placing]);
  useEffect(() => {
    if (placing) AccessibilityInfo.announceForAccessibility(PLACING_SPOKEN);
  }, [placing]);
}

/** Hands a point to the form for a meeting point: the one that was tapped, or the person's own once it is known. */
function usePlacing(on: boolean, onMapPress: FestivalMapProps['onMapPress'], self: Coord | null, close: () => void) {
  const [waiting, setWaiting] = useState(false);
  // The person went on to something else, so a late position must not open the form.
  if (waiting && !on) setWaiting(false);
  const here = useCallback(
    ({ latitude, longitude }: Coord) => {
      close();
      onMapPress?.({ latitude, longitude });
    },
    [close, onMapPress],
  );
  useEffect(() => {
    if (waiting && self) here(self);
  }, [waiting, self, here]);
  return { here, mySpot: () => setWaiting(true) };
}

/** Moves the map to your own dot, at once or when the first position comes. From far away the festival (`home`) stays in view. */
function useShowSelf(page: PhoneMapPage | null, self: MapDockModel['marks']['self'], home: MapDockModel['home'] | null, geoState: string) {
  const [waiting, setWaiting] = useState(false);
  const now = useCallback(() => {
    if (!self) return;
    if (home) page?.call('goHome', home);
    else page?.call('show', { points: [self], maxZoom: LOCATE_ZOOM });
  }, [page, self, home]);
  if (waiting && (geoState === 'denied' || geoState === 'unavailable')) setWaiting(false);
  useEffect(() => {
    if (!waiting || !self) return;
    now();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the first position ends the wait
    setWaiting(false);
  }, [waiting, self, now]);
  return { now, waiting, soon: () => setWaiting(true) };
}

function useCompass(page: PhoneMapPage | null, located: boolean) {
  const focused = useIsFocused();
  const lowPower = useFestivalModeStore((st) => st.lowPowerMode);
  const tell = useCallback((degrees: number | null) => page?.call('heading', degrees), [page]);
  useMapHeading(focused && located && !lowPower && page !== null, tell);
}

/** Android's Back closes what is open before it leaves the tab. */
function useBack(open: boolean, close: () => void) {
  useFocusEffect(
    useCallback(() => {
      if (!open) return undefined;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        close();
        return true;
      });
      return () => sub.remove();
    }, [open, close]),
  );
}

/** "Show on map" from another screen opens the card of the stage, once for each arrival. */
function useStageFromLink({ festival, focusStage, onFocusHandled }: FestivalMapProps, setView: (view: MapView) => void) {
  useEffect(() => {
    if (!focusStage || !festival.stages.some((stage) => stage.id === focusStage)) return;
    setView({ kind: 'stage', id: focusStage });
    onFocusHandled();
  }, [focusStage, festival.stages, onFocusHandled, setView]);
}

/** A card that a mark opened gives a screen reader's focus back to the map, and the map gives it to that mark. */
function useFocusReturn(open: boolean, page: PhoneMapPage | null, pickedRef: { current: string | null }) {
  const screen = useRef<HostInstance>(null);
  useEffect(() => {
    const mark = pickedRef.current;
    if (open || !mark) return;
    pickedRef.current = null;
    // findNodeHandle throws on a WebView ref, so the focus goes through the view around it.
    const node = findNodeHandle(screen.current);
    if (node) AccessibilityInfo.setAccessibilityFocus(node);
    page?.call('focus', mark);
  }, [open, page, pickedRef]);
  return screen;
}

const useStyles = makeStyles((t) => ({
  screen: {
    flex: 1,
    overflow: 'hidden',
    backgroundColor: t.colors.bg.primary,
  },
  unmapped: {
    flex: 1,
    justifyContent: 'center',
  },
  locate: {
    position: 'absolute',
    right: t.spacing[4],
  },
  note: {
    position: 'absolute',
  },
}));
