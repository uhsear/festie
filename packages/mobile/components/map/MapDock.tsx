import { useEffect, useEffectEvent, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  PanResponder,
  View,
  findNodeHandle,
  useWindowDimensions,
  type HostInstance,
  type LayoutChangeEvent,
  type ViewProps,
} from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { MAP_NOTE } from '@festie/shared/constants/mapCopy';
import { durationSpatial, easing, elevation, spacing } from '@festie/shared/tokens';
import { opensList, type DockAction, type MapDockModel } from '@festie/shared/utils/mapDock';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { makeStyles } from '../../hooks/useTokens';
import { isSheetDrag, releaseClosesSheet } from '../../lib/sheetLayout';
import PressableScale from '../PressableScale';
import MapDockCard from './MapDockCard';
import { MapLine, MapSlimLine, MapTiles } from './MapDockRest';
import MapList from './MapList';
import type { OnAct } from './MapParts';

interface MapDockProps {
  /** `buildMapDock(…)`. The dock keeps no state of its own about what is open. */
  model: MapDockModel;
  /** The crew that "Looking for you" goes to. */
  crewId: string | null;
  /** True while the round SOS button stands over the dock. Without it the last row takes the full width. */
  sos: boolean;
  /** From the lower edge of the header to the lower edge of the dock. */
  room: number;
  /** Space that a tab bar takes under the dock. */
  bottomInset: number;
  onAct: OnAct;
  /** The X, "Show less" or a swipe down: back to the resting dock. */
  onClose: () => void;
  /** The height the dock moves to, once per change. Locate, the notes and the map's free part follow it. */
  onHeight: (height: number) => void;
}

/** A side panel with less room than this stays folded, so a phone on its side still shows the map. */
const PANEL_LIST_ROOM = 480;
/** The least height of a card, so its title and last row always fit. */
const CARD_MIN = 230;

/**
 * The one dock of the festival map: tiles and one line at rest, or a card, "Your crew" or the list. It draws the shared
 * model and reports taps; the owner of the map holds all state. On a wide screen it is a panel at the left.
 */
export default function MapDock({ model, crewId, sos, room, bottomInset, onAct, onClose, onHeight }: MapDockProps) {
  const s = useStyles();
  const screen = useWindowDimensions();
  const { shape, view, sections } = model;
  const panel = shape.form === 'panel';
  const compact = shape.form === 'compact';
  const besideSos = sos && !panel;
  const card = model.card ?? model.crew;
  const always = panel && room >= PANEL_LIST_ROOM;
  const list = !card && (always || view.kind === 'list');
  // A line that only opens the list is no button while the list is open.
  const line = list && opensList(model.line.act) ? { ...model.line, act: null } : model.line;

  const { onLayout, heightStyle } = useDockHeight(onHeight);
  const { act, home } = useFocusReturn(card?.key ?? null, onAct);
  const open = () => onAct({ do: 'view', view: { kind: 'list' } });
  const { swipe, body } = useSwipe({ up: list ? undefined : open, down: card || list ? onClose : undefined });

  // At large text the title and the last row alone fill half a small phone, so the card takes more of the map.
  const maxCard = panel ? room * 0.92 : Math.max(CARD_MIN, room * (shape.large ? 0.8 : 0.54));
  const maxHeight = card ? Math.min(maxCard, room) : list ? room - 24 : undefined;
  const inner = (shape.panelWidth ?? screen.width - 2 * spacing[2]) - 2 * (spacing[2] + BORDER);
  const tiles = <MapTiles tiles={model.tiles} width={inner} besideSos={besideSos && compact && !list} onAct={act} />;
  // At large text the full line takes a third of the open list. The slim one is as high as the SOS button beside it.
  const lastLine = compact || (list && shape.large && !always) ? (
    <MapSlimLine line={line} besideSos={besideSos} last onAct={act} />
  ) : (
    // A panel that is always open has no handle, so focus comes back to its line.
    <MapLine ref={always ? home : undefined} line={line} besideSos={besideSos} onAct={act} />
  );

  return (
    <Animated.View
      testID="map-dock"
      style={[s.dock, panel ? [s.panel, { width: shape.panelWidth ?? undefined }] : s.wide, { bottom: bottomInset + (panel ? 12 : 0) }, heightStyle]}
      onAccessibilityEscape={card || list ? onClose : undefined}
    >
      {/* The handle lies over the content, so the swipe is on what holds both. */}
      <View style={s.clip} {...swipe}>
        <View style={[s.inside, always && s.insideNoHandle, { maxHeight }]} onLayout={onLayout}>
          {card ? (
            <MapDockCard
              // A new card starts at its top, not where the last one was scrolled to.
              key={card.key}
              card={card}
              crew={!model.card}
              names={new Map(model.marks.friends.map((f) => [f.id, f.name]))}
              crewId={crewId}
              sos={besideSos}
              body={body}
              onAct={act}
              onClose={onClose}
            />
          ) : list ? (
            // The list has a row for every tile. With two rows of tiles, or only two tiles, it starts at once.
            <MapList sections={sections} tiles={shape.large || model.tiles.length < 3 ? null : tiles} body={body} onAct={act}>
              {lastLine}
            </MapList>
          ) : (
            <>
              {compact ? <MapSlimLine line={line} besideSos={besideSos} onAct={act} /> : null}
              {tiles}
              {compact ? null : lastLine}
            </>
          )}
        </View>
        {always ? null : (
          <PressableScale
            ref={home}
            style={s.handle}
            onPress={list ? onClose : open}
            accessibilityRole="button"
            accessibilityLabel={list ? MAP_NOTE.showLess : MAP_NOTE.openList}
            accessibilityState={{ expanded: list }}
          >
            <View style={s.grip} />
          </PressableScale>
        )}
      </View>
    </Animated.View>
  );
}

/** The new words are there at once, held at the lower edge. Only the height eases, so two texts never lie on each other. */
function useDockHeight(onHeight: (height: number) => void) {
  const reduceMotion = useReduceMotion();
  const height = useSharedValue(0);
  const last = useRef(0);
  const onLayout = (event: LayoutChangeEvent) => {
    const next = Math.round(event.nativeEvent.layout.height) + 2 * BORDER;
    if (next === last.current) return;
    const still = reduceMotion || last.current === 0;
    last.current = next;
    height.set(still ? next : withTiming(next, { duration: durationSpatial.med, easing: Easing.bezier(...easing.out.bezier) }));
    onHeight(next);
  };
  const heightStyle = useAnimatedStyle(() => ({ height: height.get() }));
  return { onLayout, heightStyle };
}

const opensCard = (action: DockAction) =>
  action.do === 'meet-here' || (action.do === 'view' && action.view.kind !== 'list' && action.view.kind !== 'rest');

/** A card that a tap in the dock opened gives a screen reader's focus back to the dock. The map does it for its marks. */
function useFocusReturn(cardKey: string | null, onAct: OnAct) {
  const home = useRef<HostInstance>(null);
  const asked = useRef(false);
  const fromDock = useRef(false);
  const act = (action: DockAction) => {
    asked.current = opensCard(action);
    onAct(action);
  };
  useEffect(() => {
    if (cardKey) {
      fromDock.current = asked.current;
      asked.current = false;
      return;
    }
    if (!fromDock.current) return;
    fromDock.current = false;
    const node = home.current && findNodeHandle(home.current);
    if (node) AccessibilityInfo.setAccessibilityFocus(node);
  }, [cardKey]);
  return { act, home };
}

/** Swipes on the dock do what the handle does. A touch that starts on `body`, the part that scrolls, never moves the dock. */
function useSwipe({ up, down }: { up?: () => void; down?: () => void }) {
  const [release, setRelease] = useState<{ dy: number; vy: number } | null>(null);
  // Made once, so a new render cannot drop a swipe. It only records the release.
  const [areas] = useState(() => {
    let onBody = false;
    const pan = PanResponder.create({
      // Capture goes from the outside in, so `body` answers after this. A second finger does not change where the drag started.
      onStartShouldSetPanResponderCapture: (e) => {
        if (e.nativeEvent.touches.length === 1) onBody = false;
        return false;
      },
      onMoveShouldSetPanResponder: (_, g) => !onBody && isSheetDrag(g.dx, Math.abs(g.dy)),
      onPanResponderRelease: (_, g) => setRelease({ dy: g.dy, vy: g.vy }),
    });
    const body: ViewProps = {
      onStartShouldSetResponderCapture: () => {
        onBody = true;
        return false;
      },
    };
    return { swipe: pan.panHandlers, body };
  });
  const settle = useEffectEvent(({ dy, vy }: { dy: number; vy: number }) => {
    if (releaseClosesSheet(dy, vy)) down?.();
    else if (releaseClosesSheet(-dy, -vy)) up?.();
  });
  useEffect(() => {
    if (release) settle(release);
  }, [release]);
  return areas;
}

const BORDER = 1;

const useStyles = makeStyles((t) => ({
  dock: {
    position: 'absolute',
    borderRadius: t.radii.lg,
    borderWidth: BORDER,
    borderColor: t.colors.border.edge,
    backgroundColor: t.colors.bg.card,
    ...elevation.high,
  },
  wide: {
    left: t.spacing[2],
    right: t.spacing[2],
  },
  panel: {
    left: t.spacing[3],
  },
  // Apart from the dock, because a view that clips has no shadow on iOS.
  clip: {
    flex: 1,
    overflow: 'hidden',
    borderRadius: t.radii.lg - BORDER,
  },
  inside: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: 18,
    paddingHorizontal: t.spacing[2],
    paddingBottom: t.spacing[2],
  },
  insideNoHandle: {
    paddingTop: 10,
  },
  handle: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grip: {
    width: 36,
    height: 4,
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.text.muted,
    opacity: 0.6,
  },
}));
