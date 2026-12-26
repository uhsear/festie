/**
 * GuideView.tsx: "Guide me" on the whole screen. The free space shows the one picture that is true now, the panel under
 * it says it in words, and "Where to?" changes the place. What is true comes from useGuide().
 */
import { useCallback, useRef, useState } from 'react';
import { View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { durationSpatial, easing } from '@festie/shared/tokens';
import type { Coord } from '@festie/shared/utils';
import { aimAt, ARRIVE_M, plantsFlag } from '@festie/shared/utils/guide';
import type { GuidePlace } from '@festie/shared/utils/guideTargets';
import { useGuide, type Guide } from '../../hooks/useGuide';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { makeStyles } from '../../hooks/useTokens';
import type { GuideStart } from '../../lib/guideRoute';
import GuideArrival from './GuideArrival';
import GuideArrow from './GuideArrow';
import GuidePanel, { type GuidePanelProps } from './GuidePanel';
import { GuideDial, GuideEight, GuideNear, GuidePerson, GuideSearch } from './GuidePictures';
import GuideRing, { GuideLandmarks, GuideSpot, SPOT_FROM_M, guideRingRadius, useGuideTurn, type GuideAim, type GuideLandmark } from './GuideRing';
import WhereToSheet from './WhereToSheet';

/** "Face it and tap" is about a place in sight. */
const FACE_IT_M = 400;
/** A weak compass still has an arrow, so its button must not take the room of it. Once there, it stays a little longer. */
const FACE_IT_ROOM = 280;
const FACE_IT_KEEP = 200;

const M_PER_DEG = 111_195;

/** An area in metres [east, north] of the user. */
export function outlineFrom(self: Coord, rings: NonNullable<GuidePlace['rings']>): [number, number][][] {
  const perLng = M_PER_DEG * Math.cos((self.latitude * Math.PI) / 180);
  return rings.map((ring) => ring.map(([lng, lat]) => [(lng - self.longitude) * perLng, (lat - self.latitude) * M_PER_DEG]));
}

/** The stages for the rim, the closest first. Beside one, its direction says nothing. */
export function landmarksFrom(self: Coord, { places, place, colors }: Pick<Guide, 'places' | 'place' | 'colors'>): GuideLandmark[] {
  return places
    .filter((p) => p.kind === 'stage' && p.key !== place?.key)
    .map((p) => ({ p, aim: aimAt(p, self) }))
    .filter(({ aim }) => aim.distanceM > ARRIVE_M.stage)
    .sort((a, b) => a.aim.distanceM - b.aim.distanceM)
    .map(({ p, aim }) => ({ id: p.key, name: p.name, color: colors[p.key], bearingDeg: aim.bearingDeg }));
}

/** True while the user can mend the direction by hand: the place is in sight and the compass is the trouble. */
export function offersFaceIt({ place, walk }: Pick<Guide, 'place' | 'walk'>, free: number, shown: boolean): boolean {
  if (walk?.view.state !== 'go' || !place || place.kind === 'zone' || !(walk.distanceM < FACE_IT_M)) return false;
  const { trouble } = walk.view.facts;
  return trouble === 'calibrate' || (trouble === 'compass-unsure' && free > (shown ? FACE_IT_KEEP : FACE_IT_ROOM));
}

interface PictureProps {
  guide: Guide;
  width: number;
  height: number;
  radius: number;
}

function ArrowFace({ guide, width, height, radius, aim }: PictureProps & { aim: GuideAim }) {
  const { aims, place, walk, beats } = guide;
  const { door, spread, distanceM } = aims;
  const turn = useGuideTurn(aims.bearing, aims.heading);
  const self = walk?.self;
  if (!place || !self) return null;
  const outline = place.rings && walk.distanceM < SPOT_FROM_M ? outlineFrom(self, place.rings) : undefined;
  return (
    <>
      <GuideSpot {...{ width, height, turn, distanceM, outline }} kind={place.kind} />
      <GuideRing {...{ radius, aim, turn, door, spread, beats }} />
      <GuideLandmarks {...{ width, radius, aim, turn, door, spread }} stages={landmarksFrom(self, guide)} />
      <GuideArrow {...{ radius, aim, turn, door }} />
    </>
  );
}

/** One picture for each state. Another place starts each of them again. */
function Picture(props: PictureProps) {
  const { guide, radius } = props;
  const { place, walk, lowPower, colors, onLand } = guide;
  if (!place || !walk) return null;
  const { view, trust, onCourse, bearingDeg, circleM, arrived } = walk;
  const { key } = place;
  const mark = { ...place, color: colors[key] };
  const sos = place.kind === 'sos';
  switch (view.state) {
    case 'go':
      if (trust !== 'none') return <ArrowFace key={key} {...props} aim={{ trust, onCourse, lowPower, sos }} />;
      if (view.facts.trouble === 'calibrate') return <GuideEight key={key} radius={radius} />;
      // In an area, for the seconds before it counts as the arrival, there is no direction to show.
      return Number.isFinite(bearingDeg) ? <GuideDial key={key} {...{ radius, mark, bearingDeg }} /> : <GuideNear key={key} {...{ radius, sos }} errorM={circleM} />;
    case 'near':
      return <GuideNear key={key} {...{ radius, sos }} errorM={circleM} />;
    case 'here':
      if (!plantsFlag(place.kind)) return <GuidePerson key={key} {...{ radius, mark }} />;
      return <GuideArrival key={key} {...{ radius, onLand }} walkedIn={arrived?.walkedIn === true} fromDeg={arrived?.fromDeg} filled={arrived?.wasOnCourse === true && !lowPower} />;
    case 'gone':
      return <GuidePerson key={`${key} gone`} {...{ radius, mark }} lost />;
    default:
      return <GuideSearch key={key} {...{ radius, mark }} searching={view.state === 'finding'} />;
  }
}

/**
 * The free space above the panel. The drawing is as high as the screen and slides, so the picture glides to its new middle
 * together with the panel, without a new layout.
 */
function useStage(reduceMotion: boolean) {
  const { height } = useWindowDimensions();
  const [free, setFree] = useState<{ width: number; height: number } | null>(null);
  const middle = useSharedValue(0);
  const placed = useRef(false);
  const onLayout = useCallback(
    ({ nativeEvent: { layout } }: LayoutChangeEvent) => {
      const to = (layout.height - height) / 2;
      middle.set(placed.current && !reduceMotion ? withTiming(to, { duration: durationSpatial.med, easing: Easing.bezier(...easing.out.bezier) }) : to);
      placed.current = true;
      setFree({ width: layout.width, height: layout.height });
    },
    [height, middle, reduceMotion],
  );
  const slide = useAnimatedStyle(() => ({ transform: [{ translateY: middle.get() }] }));
  return { free, onLayout, style: [{ height }, slide], height };
}

export interface GuideViewProps {
  start: GuideStart;
  /** Changes when a button asks for the same start again. */
  visit?: string;
  /** False while another screen covers this one: then every sensor rests. */
  focused: boolean;
  onClose: () => void;
  /** For the map face. Without it there is only the arrow. */
  face?: GuidePanelProps['face'];
}

export default function GuideView({ start, visit, focused, onClose, face }: GuideViewProps) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const guide = useGuide({ start, visit, focused, onClose });
  const stage = useStage(useReduceMotion());
  const { place, walk, sheetOpen } = guide;
  const [faceIt, setFaceIt] = useState(false);
  const { free } = stage;
  const canFaceIt = free !== null && offersFaceIt(guide, free.height, faceIt);
  if (canFaceIt !== faceIt) setFaceIt(canFaceIt);
  return (
    <View style={styles.screen}>
      <View style={[styles.free, { marginTop: insets.top }]} onLayout={stage.onLayout}>
        <Animated.View style={[styles.drawing, stage.style]} pointerEvents="none">
          {free ? <Picture guide={guide} width={free.width} height={stage.height} radius={guideRingRadius(free.width, free.height)} /> : null}
        </Animated.View>
      </View>
      {place && walk ? (
        <GuidePanel
          placeKey={place.key}
          view={walk.view}
          face={face}
          canFaceIt={canFaceIt}
          nudge={guide.nudge}
          crewId={guide.crewId}
          sheetOpen={sheetOpen}
          onAction={guide.act}
          onSay={guide.say}
        />
      ) : null}
      <WhereToSheet
        visible={sheetOpen}
        onClose={guide.closeSheet}
        onPick={guide.pick}
        places={guide.places}
        currentKey={place?.key ?? null}
        lastKey={guide.lastKey}
        self={guide.self}
        units={guide.units}
        setLineOf={guide.setLineOf}
        stageColors={guide.colors}
      />
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  screen: {
    flex: 1,
    backgroundColor: t.colors.bg.primary,
  },
  free: {
    flex: 1,
    overflow: 'hidden',
  },
  drawing: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
}));
