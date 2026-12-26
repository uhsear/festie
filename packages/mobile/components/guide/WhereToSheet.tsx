/**
 * WhereToSheet.tsx: "Where to?", every place a person can be guided to, two taps from the arrow. Display only: the
 * places come from guideTargets() and your own position comes in as one sample, so nothing here reads a sensor or a store.
 */
import { useEffect, useRef, type ComponentRef, type ReactNode } from 'react';
import { AccessibilityInfo, ScrollView, Text, View, findNodeHandle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LIVE_LOCATION } from '@festie/shared/constants';
import { durationSpatial } from '@festie/shared/tokens';
import { MAP_AMENITY_CATEGORIES, type Coord } from '@festie/shared/utils';
import { aimAt, arrowTrust, DEAD_FIX_MS, positionErrorM, type GuideKind } from '@festie/shared/utils/guide';
import { nearestOfType, type GuidePlace } from '@festie/shared/utils/guideTargets';
import { agoWords, distanceSpoken, NO_GO_LINE, turnFor, turnWord, type GuideSet, type Units } from '@festie/shared/utils/guideWords';
import { makeStyles, typeStyle, useLargeText, useTokens, MAX_FONT_SCALE } from '../../hooks/useTokens';
import { placeTypeName } from '../../lib/guidePlaces';
import { ensureStageTextContrast } from '../../lib/stageTextContrast';
import { safeStageColor } from '../../lib/stageColor';
import Avatar from '../Avatar';
import DisplayWords from '../DisplayWords';
import EndFade, { useScrollMore } from '../EndFade';
import PressableScale from '../PressableScale';
import Row from '../Row';
import SheetShell from '../SheetShell';
import Sign from '../Sign';
import { StageRail } from '../StageName';
import { GuideDisc } from './GuidePictures';
import GuideRowArrow, { INSIDE_LABEL, type GuideWay } from './GuideRowArrow';

const COPY = {
  title: 'Where to?',
  close: 'Close',
  back: 'Go back to',
  lastPlace: 'Your last place',
  crew: 'Crew',
  nearest: 'Nearest',
  places: 'Places',
  stages: 'Stages',
  areas: 'Areas',
  toEdge: 'To the nearest edge',
  empty: 'No other place to guide you to yet. Stages, water and your crew show here once they have a spot on the map.',
} as const;

/** Where you stand and which way you face, sampled about twice a second while the sheet is open. */
export interface GuideSelf {
  coord: Coord;
  accuracyM: number | null;
  /** Age of the position. */
  ageMs: number;
  /** Degrees from true north. Null without a heading. */
  headingDeg: number | null;
  headingErrDeg: number | null;
}

const ARROW_STEP_DEG = 5;

/** The distance to a place, and its direction only when the big arrow would be sure of it too. */
export function wayTo(place: GuidePlace, self: GuideSelf): GuideWay {
  const aim = aimAt(place, self.coord);
  const errorM = positionErrorM(self.accuracyM, self.ageMs, place.accuracyM, place.driftMs);
  const { trust } = arrowTrust('rough', self.headingErrDeg, aim.distanceM, errorM, self.ageMs, place.driftMs, place.accuracyM);
  const off = trust === 'sure' && self.headingDeg !== null ? ((aim.bearingDeg - self.headingDeg + 540) % 360) - 180 : null;
  return { distanceM: aim.distanceM, offDeg: off === null ? null : Math.round(off / ARROW_STEP_DEG) * ARROW_STEP_DEG, inside: aim.inside };
}

interface GroupsInput {
  /** The place you are guided to now: it is left out. */
  currentKey: string | null;
  lastKey: string | null;
  self: GuideSelf | null;
}

/** The groups in the order of the sheet. `places` are already without friends who stopped sharing. */
export function whereToGroups(places: readonly GuidePlace[], { currentKey, lastKey, self }: GroupsInput) {
  const rest = places.filter((p) => p.key !== currentKey);
  const of = (...kinds: GuideKind[]) => rest.filter((p) => kinds.includes(p.kind));
  const types = [...new Set([...MAP_AMENITY_CATEGORIES, ...rest.flatMap((p) => p.amenityType ?? [])])];
  return {
    sos: of('sos'),
    last: rest.filter((p) => p.key === lastKey),
    crew: of('meeting-point', 'peer'),
    // Without a position nobody knows which one is nearest, so each place stands there with its own name.
    nearest: self ? types.flatMap((type) => nearestOfType(rest, type, self.coord) ?? []) : [],
    places: self ? [] : of('amenity', 'gate'),
    stages: of('stage'),
    areas: of('zone'),
  };
}

const isOld = (place: GuidePlace) => place.kind === 'peer' && (place.ageMs ?? 0) > LIVE_LOCATION.FRESH_MS;

function spokenWay(way: GuideWay, units: Units): string[] {
  if (way.inside) return [INSIDE_LABEL];
  const turn = way.offDeg === null ? [] : [turnWord(turnFor(null, way.offDeg, Math.abs(way.offDeg) <= 10), 'sure').toLowerCase()];
  return [distanceSpoken(way.distanceM, units), ...turn].filter(Boolean);
}

export interface WhereToSheetProps {
  visible: boolean;
  /** Closed without a new place. A pick calls only `onPick`. */
  onClose: () => void;
  /** The key of a place. Close the sheet and start a new guide. */
  onPick: (key: string) => void;
  /** guideTargets(), in its order. */
  places: readonly GuidePlace[];
  currentKey: string | null;
  lastKey: string | null;
  /** Null without a position: the list still works, without distances. */
  self: GuideSelf | null;
  units: Units;
  /** setLine() with the clock of the festival: "Kestrel starts 9:45". */
  setLineOf: (set: GuideSet) => string | null;
  /** The colour of each stage from the festival data, by place key. */
  stageColors?: Readonly<Record<string, string | undefined>>;
}

export default function WhereToSheet({ visible, onClose, ...list }: WhereToSheetProps) {
  const styles = useStyles();
  return (
    <SheetShell visible={visible} onClose={onClose} backdropLabel={COPY.close} maxHeight="88%" style={styles.sheet}>
      <WhereToList {...list} />
    </SheetShell>
  );
}

function WhereToList({ onPick, places, currentKey, lastKey, self, units, setLineOf, stageColors }: Omit<WhereToSheetProps, 'visible' | 'onClose'>) {
  const t = useTokens();
  const styles = useStyles();
  const largeText = useLargeText();
  const strip = useScrollMore();
  const insets = useSafeAreaInsets();
  const titleRef = useRef<ComponentRef<typeof Text>>(null);
  // The words come first for the screen reader. It can only go there once the sheet stands.
  useEffect(() => {
    const id = setTimeout(() => {
      const node = findNodeHandle(titleRef.current);
      if (node) AccessibilityInfo.setAccessibilityFocus(node);
    }, durationSpatial.med);
    return () => clearTimeout(id);
  }, []);

  // A position this old can be anywhere, so no distance from it is worth reading.
  const known = self && self.ageMs <= DEAD_FIX_MS ? self : null;
  const groups = whereToGroups(places, { currentKey, lastKey, self: known });
  const empty = Object.values(groups).every((group) => group.length === 0);

  const pickable = (place: GuidePlace, name: string, sub: string | null) => {
    const way = known ? wayTo(place, known) : null;
    const age = isOld(place) ? [`was here ${agoWords(place.ageMs!)}`] : [];
    return {
      way: way ? <GuideRowArrow way={way} units={units} /> : null,
      onPress: () => onPick(place.key),
      label: [`Guide me to ${name}`, ...(sub ? [sub] : []), ...age, ...(place.noGo ? [NO_GO_LINE] : []), ...(way ? spokenWay(way, units) : [])].join(', '),
    };
  };
  /** `name` stands on the tile, `spoken` follows "Guide me to". */
  const tile = (place: GuidePlace, { name = place.name, spoken = name }: { name?: string; spoken?: string } = {}) => {
    const { way, onPress, label } = pickable(place, spoken, null);
    return (
      <PressableScale key={place.key} style={[styles.tile, !place.amenityType && styles.crewTile]} onPress={onPress} accessibilityRole="button" accessibilityLabel={label}>
        <PlaceSign place={place} stageColors={stageColors} />
        <Text style={styles.tileName} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {name}
        </Text>
        {place.noGo ? <NoGoLine /> : null}
        {way}
      </PressableScale>
    );
  };
  const nearestTile = (place: GuidePlace) => {
    const type = placeTypeName(place.amenityType!);
    // The nearest one is left out while you go there, so this is the one after it. Useful when that one is closed or full.
    const isNext = nearestOfType(places, place.amenityType!, known!.coord)?.key !== place.key;
    return tile(place, isNext ? { name: `Next ${type}`, spoken: `the next ${type}` } : { name: type, spoken: `the nearest ${type}` });
  };
  const rows = (group: GuidePlace[], subOf: (place: GuidePlace) => string | null, alarm = false) => (
    <View style={[styles.group, alarm && styles.alarm]}>
      {group.map((place, i) => {
        const sub = subOf(place);
        const { way, onPress, label } = pickable(place, place.name, sub);
        const second = place.noGo ? (
          <>
            {sub ? <Text style={styles.sub} maxFontSizeMultiplier={MAX_FONT_SCALE}>{sub}</Text> : null}
            <NoGoLine />
          </>
        ) : sub;
        return <Row key={place.key} lead={<PlaceSign place={place} stageColors={stageColors} />} name={place.name} second={second} end={way} label={label} onPress={onPress} divider={i > 0} inCard />;
      })}
    </View>
  );

  return (
    <>
      <Text ref={titleRef} style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={DISPLAY_SCALE}>
        <DisplayWords text={COPY.title} fontSize={styles.title.fontSize} />
      </Text>
      <ScrollView style={styles.list} contentContainerStyle={[styles.listContent, { paddingBottom: t.spacing[5] + insets.bottom }]} showsVerticalScrollIndicator={false}>
        {empty ? (
          <Text style={styles.empty} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {COPY.empty}
          </Text>
        ) : null}
        {groups.sos.length ? rows(groups.sos, (p) => (p.ageMs === undefined ? 'Sent an SOS' : `Sent an SOS ${agoWords(p.ageMs)}`), true) : null}
        {groups.last.length ? <Section title={COPY.back}>{rows(groups.last, () => COPY.lastPlace)}</Section> : null}
        {groups.crew.length ? (
          <Section title={COPY.crew}>
            <View style={styles.strip}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.stripContent} {...strip.scrollProps}>
                {groups.crew.map((place) => tile(place))}
              </ScrollView>
              <EndFade side="left" visible={strip.less} color={t.colors.bg.card} />
              <EndFade visible={strip.more} color={t.colors.bg.card} />
            </View>
          </Section>
        ) : null}
        {groups.nearest.length ? (
          <Section title={COPY.nearest}>
            <View style={styles.grid}>
              {groups.nearest.map((place) => (
                <View key={place.amenityType} style={largeText ? styles.half : styles.third}>
                  {nearestTile(place)}
                </View>
              ))}
            </View>
          </Section>
        ) : null}
        {groups.places.length ? (
          <Section title={COPY.places}>
            {rows(groups.places, (p) => {
              const type = placeTypeName(p.amenityType ?? '');
              return type === p.name ? null : type;
            })}
          </Section>
        ) : null}
        {groups.stages.length ? <Section title={COPY.stages}>{rows(groups.stages, (p) => (p.set ? setLineOf(p.set) : null))}</Section> : null}
        {groups.areas.length ? <Section title={COPY.areas}>{rows(groups.areas, () => COPY.toEdge)}</Section> : null}
      </ScrollView>
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const styles = useStyles();
  return (
    <View>
      <Text style={styles.section} accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {title}
      </Text>
      {children}
    </View>
  );
}

/** The warning of the guide, in its words and with its sign. */
function NoGoLine() {
  const t = useTokens();
  const styles = useStyles();
  return (
    <View style={styles.noGo}>
      <Sign name="triangle-alert" size={t.iconSize.sm} color={t.colors.accent.amber} />
      <Text style={styles.noGoText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {NO_GO_LINE}
      </Text>
    </View>
  );
}

/** What stands before the name: the face, the disc that the map and the guide show too, or the colour of a stage. */
function PlaceSign({ place, stageColors }: { place: GuidePlace; stageColors: WhereToSheetProps['stageColors'] }) {
  const t = useTokens();
  switch (place.kind) {
    case 'peer':
      return <Avatar name={place.name} size={FACE} old={isOld(place)} decorative />;
    case 'stage':
    case 'zone':
      // The colours are made for a dark ground. This darkens them on a light one until they can be seen.
      return <StageRail color={ensureStageTextContrast(safeStageColor(stageColors?.[place.key], t.colors.stage.fallback), t.colors.bg.card)} />;
    default:
      return <GuideDisc mark={place} size={FACE} />;
  }
}

/** Display text is large already, so it grows less than the rest. */
const DISPLAY_SCALE = 1.2;
const FACE = 32;

const useStyles = makeStyles((t) => ({
  // The list runs to the lower edge of the sheet and keeps its last row clear of it.
  sheet: {
    paddingHorizontal: t.spacing[4],
    paddingBottom: 0,
  },
  title: {
    ...typeStyle('heading'),
    color: t.colors.text.primary,
    paddingHorizontal: t.spacing[1],
  },
  list: {
    flexShrink: 1,
  },
  listContent: {
    gap: t.spacing[4],
  },
  empty: {
    ...typeStyle('body'),
    color: t.colors.text.secondary,
    paddingHorizontal: t.spacing[1],
  },
  section: {
    ...typeStyle('label', 600, { brandFace: true }),
    color: t.colors.text.secondary,
    marginBottom: t.spacing[2],
    paddingHorizontal: t.spacing[1],
  },
  // To the edges of the sheet, so a tile leaves under the edge and not in the middle of nowhere.
  strip: {
    marginHorizontal: -t.spacing[4],
  },
  stripContent: {
    gap: t.spacing[2],
    paddingHorizontal: t.spacing[4],
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    margin: -t.spacing[1],
  },
  third: {
    width: '33.33%',
    padding: t.spacing[1],
  },
  half: {
    width: '50%',
    padding: t.spacing[1],
  },
  tile: {
    minHeight: 88,
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: t.spacing[1],
    paddingHorizontal: t.spacing[1],
    paddingVertical: t.spacing[2],
    borderRadius: t.radii.default,
    backgroundColor: t.colors.overlay[2],
    overflow: 'hidden',
  },
  crewTile: {
    minWidth: 104,
    maxWidth: 152,
    paddingHorizontal: t.spacing[2],
  },
  tileName: {
    ...typeStyle('label', 600, { brandFace: true }),
    lineHeight: 18,
    color: t.colors.text.primary,
    textAlign: 'center',
  },
  sub: {
    ...typeStyle('label', 400, { brandFace: true }),
    color: t.colors.text.secondary,
  },
  noGo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[1],
  },
  noGoText: {
    ...typeStyle('label', 500, { brandFace: true }),
    flexShrink: 1,
    color: t.colors.text.primary,
  },
  group: {
    borderRadius: t.radii.default,
    backgroundColor: t.colors.overlay[2],
    overflow: 'hidden',
  },
  alarm: {
    borderWidth: 2,
    borderColor: t.colors.accent.coral,
  },
}));
