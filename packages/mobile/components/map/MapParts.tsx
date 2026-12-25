import type { ReactNode } from 'react';
import { Text, View, useWindowDimensions, type GestureResponderEvent } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { useUIStore } from '@festie/shared/stores';
import { amenityGlyph, avatarInk, getAvatarColor, getInitials, shadeForDaylight } from '@festie/shared/utils';
import type { DockAction, DockMark, DockRow } from '@festie/shared/utils/mapDock';
import { makeStyles, typeStyle, useLargeText, useTokens } from '../../hooks/useTokens';
import AmenityIcon from '../AmenityIcon';
import Avatar from '../Avatar';
import FestieIcon from '../FestieIcon';
import PressableScale from '../PressableScale';

/** Everything a tap in the dock can ask for. The owner of the map has one switch over `do`. */
export type OnAct = (action: DockAction) => void;

/** What the round SOS button takes from the end of the dock's last row, with the air beside it. */
export const SOS_ROOM = 76;

const SIGNS = {
  close: 'M6 6l12 12M18 6L6 18',
  open: 'M9 5l7 7-7 7',
  list: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  save: 'M12 3v12M7 10l5 5 5-5M4 20h16',
  stage: 'M3 20V7a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v13M3 17h18',
  share:
    'M15 5a3 3 0 1 0 6 0a3 3 0 1 0-6 0M3 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0M15 19a3 3 0 1 0 6 0a3 3 0 1 0-6 0M8.6 13.5l6.8 4M15.4 6.5l-6.8 4',
} as const;

/** The line signs of the dock. Decorative: the control or the words beside it carry the name. */
export function Sign({ name, size, color }: { name: keyof typeof SIGNS; size: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessible={false} importantForAccessibility="no">
      <Path d={SIGNS[name]} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

interface RoundPressProps {
  sign: keyof typeof SIGNS;
  label: string;
  onPress: (event: GestureResponderEvent) => void;
  expanded?: boolean;
}

/** A sign that is a button, 44 round. */
export function RoundPress({ sign, label, onPress, expanded }: RoundPressProps) {
  const t = useTokens();
  const s = useStyles();
  return (
    <PressableScale
      style={s.round}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={expanded === undefined ? undefined : { expanded }}
    >
      <Sign name={sign} size={t.iconSize.md} color={t.colors.text.secondary} />
    </PressableScale>
  );
}

/** The upright bar of a stage, an SOS or a meeting. As high as its row. */
export function Rail({ color, short = false }: { color: string; short?: boolean }) {
  const s = useStyles();
  return <View style={[s.rail, short && s.railShort, { backgroundColor: color }]} />;
}

/** A stage's colour as its mark on the map has it: shaded for Daylight. */
export function useStageInk(color: string | null | undefined): string {
  const t = useTokens();
  const daylight = useUIStore((st) => st.theme) === 'daylight';
  if (!color) return t.colors.stage.fallback;
  return daylight ? shadeForDaylight(color) : color;
}

function Face({ name, old, large }: { name: string; old: boolean; large: boolean }) {
  const t = useTokens();
  const s = useStyles();
  if (!old) return <Avatar name={name} size={large ? 'md' : 'sm'} borderColor={t.colors.bg.card} decorative />;
  return (
    <View style={[s.disc, large && s.discLarge, s.old]}>
      <Text style={[s.initials, { color: t.colors.text.secondary }]} maxFontSizeMultiplier={1}>
        {getInitials(name)}
      </Text>
    </View>
  );
}

/** Up to three faces that overlap, for "Maya, Jo and 7 more are here". */
export function Faces({ names }: { names: readonly string[] }) {
  const s = useStyles();
  return (
    <View style={s.faces}>
      {names.slice(0, 3).map((name, i) => {
        const ink = avatarInk(getAvatarColor(name));
        return (
          <View key={i} style={[s.face, i > 0 && s.faceNext, { backgroundColor: ink.background }]}>
            <Text style={[s.initials, { color: ink.color }]} maxFontSizeMultiplier={1}>
              {getInitials(name)}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

/** A swatch of a zone. A no-go area is striped, as on the map, so it does not rest on red alone. */
function ZoneSwatch({ color, noGo }: { color: string; noGo: boolean }) {
  return (
    <Svg width={16} height={16} viewBox="0 0 16 16">
      <Rect x={1} y={1} width={14} height={14} rx={4} fill={color} fillOpacity={noGo ? 0 : 0.2} stroke={color} strokeWidth={2} />
      {noGo ? <Path d="M4 11.5L11.5 4M8 14L14 8" stroke={color} strokeWidth={2} /> : null}
    </Svg>
  );
}

function SosDisc({ large }: { large: boolean }) {
  const t = useTokens();
  const s = useStyles();
  const ground = t.colors.accent.coralStrong;
  return (
    <View style={[s.disc, large && s.discLarge, { backgroundColor: ground }]}>
      <Text style={[s.initials, { color: t.colors.text.onAccent }]} maxFontSizeMultiplier={1}>
        SOS
      </Text>
    </View>
  );
}

/** The picture at the left of a row, or of a card's title when `large`. Decorative. */
export function Mark({ mark, large = false }: { mark: DockMark; large?: boolean }) {
  const t = useTokens();
  const theme = useUIStore((st) => st.theme);
  const stage = useStageInk(mark.kind === 'stage' ? mark.color : null);
  const zone = useStageInk(mark.kind === 'zone' ? mark.color : null);
  const icon = large ? t.iconSize.lg : t.iconSize.md;
  switch (mark.kind) {
    case 'stage':
      return <Rail color={stage} />;
    case 'place':
      return <AmenityIcon type={mark.type} size={icon} color={amenityGlyph(mark.type, theme).color} />;
    case 'face':
      return <Face name={mark.name} old={mark.old} large={large} />;
    case 'zone':
      return <ZoneSwatch color={zone} noGo={mark.noGo} />;
    case 'sos':
      return <SosDisc large={large} />;
    case 'meet':
      return <FestieIcon name="meet" size={icon} color={t.colors.accent.aqua} />;
    case 'live':
      return <LiveSpot />;
  }
}

/** The dot of a running share. The words beside it say what it means. */
export function LiveSpot() {
  const s = useStyles();
  return <View style={s.live} />;
}

/** Rows that only tell something, or whose words are a sentence, stay in the regular weight. */
const QUIET = new Set(['now', 'none', 'here', 'near', 'phone', 'where']);
/** Wide marks: the ones under each other in "Your crew" stand on one line. */
const isWide = (mark: DockMark) => mark.kind === 'face' || mark.kind === 'sos';

interface MapRowProps {
  row: DockRow;
  onAct: OnAct;
  /** In the list every row opens something, so an arrow on each says nothing. */
  arrow?: boolean;
  /** Gives small signs the room of a face, so the words of all rows start on one line. */
  roomy?: boolean;
  /** The people that a "… are here" row is about. */
  faces?: readonly string[];
}

/** One row of a card, the crew view or the list. */
export function MapRow({ row, onAct, arrow = false, roomy = false, faces }: MapRowProps) {
  const t = useTokens();
  const s = useStyles();
  const { act, mark } = row;
  if (row.key === 'now' || row.key === 'next') return <SetLine row={row} onAct={onAct} />;
  const quiet = QUIET.has(row.key) || mark?.kind === 'zone';
  const inside = (
    <>
      {mark ? (
        <View style={[s.mark, (roomy || isWide(mark)) && s.markWide, mark.kind === 'stage' && s.markRail]}>
          <Mark mark={mark} />
        </View>
      ) : null}
      {faces ? <Faces names={faces} /> : null}
      <View style={s.words}>
        {row.lead ? <Text style={s.small}>{row.lead}</Text> : null}
        <Text style={[s.title, quiet && s.titleQuiet]}>{row.title}</Text>
        {row.detail ? <Text style={s.small}>{row.detail}</Text> : null}
      </View>
      {row.value ? <Text style={s.value}>{row.value}</Text> : null}
      {arrow && act ? <Sign name="open" size={t.iconSize.compact} color={t.colors.text.muted} /> : null}
    </>
  );
  const tall = row.lead || row.detail || mark;
  return <RowGround act={act} onAct={onAct} words={[row.lead, row.title, row.detail, row.value]} tall={!!tall}>{inside}</RowGround>;
}

interface RowGroundProps {
  act: DockAction | null;
  onAct: OnAct;
  words: (string | undefined)[];
  tall?: boolean;
  disabled?: boolean;
  label?: string;
  children: ReactNode;
}

/** The touch area of a row, or plain words when it opens nothing. A screen reader hears one name either way. */
export function RowGround({ act, onAct, words, tall = false, disabled = false, label, children }: RowGroundProps) {
  const s = useStyles();
  const name = label ?? words.filter(Boolean).join(', ');
  const style = [s.row, tall && s.rowTall];
  if (!act) {
    return (
      <View style={style} accessible accessibilityLabel={name}>
        {children}
      </View>
    );
  }
  return (
    <PressableScale
      style={style}
      pressedScale={0.98}
      onPress={() => onAct(act)}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityState={{ disabled }}
    >
      {children}
    </PressableScale>
  );
}

/** "Now  Low Tide  until 10:00". At large text the time goes under the artist, so neither is cut. */
function SetLine({ row, onAct }: { row: DockRow; onAct: OnAct }) {
  const s = useStyles();
  const large = useLargeText();
  const { fontScale } = useWindowDimensions();
  const now = row.key === 'now';
  return (
    <RowGround act={row.act} onAct={onAct} words={[row.lead, row.title, row.value]}>
      <Text style={[s.lead, now && s.leadNow, { width: LEAD_WIDTH * fontScale }]}>{row.lead}</Text>
      <View style={large ? s.words : s.line}>
        <Text style={[s.title, now && s.titleQuiet, !large && s.lineTitle]} numberOfLines={large ? 3 : 1}>
          {row.title}
        </Text>
        {row.value ? <Text style={s.value}>{row.value}</Text> : null}
      </View>
    </RowGround>
  );
}

/** "Next" at text size 1, with a little air, so "Now" and "Next" start their artists on one line. */
const LEAD_WIDTH = 38;

const useStyles = makeStyles((t) => ({
  round: {
    width: 44,
    height: 44,
    borderRadius: t.radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rail: {
    width: 4,
    minHeight: 32,
    alignSelf: 'stretch',
    borderRadius: t.radii.pill,
  },
  railShort: {
    minHeight: 18,
    height: 18,
    alignSelf: 'center',
  },
  disc: {
    width: 32,
    height: 32,
    borderRadius: t.radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  discLarge: {
    width: 40,
    height: 40,
  },
  old: {
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: t.colors.text.muted,
  },
  initials: typeStyle('caption', 700),
  faces: {
    flexDirection: 'row',
  },
  face: {
    width: 30,
    height: 30,
    borderRadius: t.radii.pill,
    borderWidth: 2,
    borderColor: t.colors.bg.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  faceNext: {
    marginLeft: -t.spacing[1],
  },
  live: {
    width: 8,
    height: 8,
    borderRadius: t.radii.pill,
    backgroundColor: t.colors.live.fill,
  },
  row: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: t.spacing[2],
    paddingVertical: t.spacing[1],
    borderRadius: t.radii.default,
  },
  rowTall: {
    minHeight: 52,
  },
  mark: {
    width: 22,
    alignItems: 'center',
  },
  markWide: {
    width: 32,
  },
  markRail: {
    width: 4,
  },
  words: {
    flex: 1,
    minWidth: 0,
  },
  line: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  lineTitle: {
    flex: 1,
  },
  title: {
    ...typeStyle('label', 600, { brandFace: true }),
    color: t.colors.text.primary,
  },
  titleQuiet: typeStyle('label', 400, { brandFace: true }),
  small: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  value: {
    ...typeStyle('label', 400, { brandFace: true, tabular: true }),
    color: t.colors.text.secondary,
  },
  lead: {
    ...typeStyle('label', 600, { brandFace: true }),
    color: t.colors.text.secondary,
  },
  leadNow: {
    color: t.colors.live.text,
  },
}));
