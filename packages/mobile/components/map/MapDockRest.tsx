import type { Ref } from 'react';
import { Text, View, type HostInstance } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { SIGN_STROKE } from '@festie/shared/brand/signs';
import { TILE_VALUE } from '@festie/shared/constants/mapCopy';
import { useUIStore } from '@festie/shared/stores';
import { amenityGlyph } from '@festie/shared/utils';
import type { DockLine, DockTile } from '@festie/shared/utils/mapDock';
import { makeStyles, typeStyle, useLargeText, useTokens } from '../../hooks/useTokens';
import AmenityIcon from '../AmenityIcon';
import FestieIcon from '../FestieIcon';
import PressableScale from '../PressableScale';
import Sign from '../Sign';
import { Rail, SOS_ROOM, useStageInk, type OnAct } from './MapParts';

/** The tiles stop growing here, so the words of five or six keep their place. */
const TILE_CAP = 1.3;
/** Four tiles need every pixel of a 320 phone, so they come closer to the round button and to the edge than words do. */
const TILE_SOS_ROOM = SOS_ROOM - 8;
const TILE_OUTDENT = 4;
/** Widths at text size 1, from the font of the app. A digit is wider than a letter, and the small value is 12 px, not 14. */
const LETTER = 7.1;
const DIGIT_MORE = 1.7;
const SMALL = 12 / 14;
/** Growing stops a little early, because a screen may round every letter up. */
const ROUNDING = 0.97;
const LABEL = 50;
const WIDE_LABEL: Partial<Record<DockTile['key'], number>> = { toilet: 63, charging: 53 };
/** Icon, words and air of one of two wide tiles. */
const FEW_WIDTH = 112;

/** How much the words of one row can grow, and whether the values need the small size. So no tile pushes the next one out. */
function fitRow(tiles: readonly DockTile[], room: number, air: number) {
  const fits = (size: number) => {
    const words = tiles.map(({ key, value }) =>
      Math.max(WIDE_LABEL[key] ?? LABEL, size * (value.length * LETTER + value.replace(/\D/g, '').length * DIGIT_MORE)),
    );
    return (room - air * tiles.length) / words.reduce((sum, width) => sum + width, 0);
  };
  const small = fits(1) < 1;
  return { small, grow: Math.min(TILE_CAP, Math.max(1, ROUNDING * fits(small ? SMALL : 1))) };
}
/** The one slim line of a small phone. */
const SLIM_CAP = 1.2;

interface MapTilesProps {
  tiles: readonly DockTile[];
  /** The room inside the dock. */
  width: number;
  besideSos: boolean;
  onAct: OnAct;
}

/** Crew, water, restrooms, first aid, way out: one row of up to five, two rows of three, or two wide ones. */
export function MapTiles({ tiles, width, besideSos, onAct }: MapTilesProps) {
  const s = useStyles();
  if (!tiles.length) return null;
  const few = tiles.length === 2;
  const six = tiles.length === 6;
  if (six) {
    // SOS is as high as one row, so the first row keeps the full width.
    return (
      <View style={s.six}>
        <TileRow tiles={tiles.slice(0, 3)} width={width} besideSos={false} form="six" onAct={onAct} />
        <TileRow tiles={tiles.slice(3)} width={width} besideSos={besideSos} form="six" onAct={onAct} />
      </View>
    );
  }
  return <TileRow tiles={tiles} width={width} besideSos={besideSos} form={few ? 'few' : 'row'} onAct={onAct} />;
}

function TileRow({ tiles, width, besideSos, form, onAct }: MapTilesProps & { form: 'row' | 'few' | 'six' }) {
  const s = useStyles();
  const few = form === 'few';
  const room = width - (besideSos ? TILE_SOS_ROOM - TILE_OUTDENT : 0);
  const { small, grow } =
    form === 'row'
      ? fitRow(tiles, room, besideSos ? 2 : 4)
      : { small: false, grow: few ? Math.min(TILE_CAP, Math.max(1, room / 2 / FEW_WIDTH)) : TILE_CAP };
  const fit = { maxFontSizeMultiplier: grow, numberOfLines: 1 };
  return (
    <View style={[s.tiles, besideSos && s.tilesBesideSos]}>
      {tiles.map((tile) => (
        <PressableScale
          key={tile.key}
          testID={`map-tile-${tile.key}`}
          style={[s.tile, besideSos ? s.tileSlim : form === 'six' && s.tileThird, form === 'six' && s.tileSix, few && s.tileFew]}
          onPress={() => onAct(tile.act)}
          accessibilityRole="button"
          accessibilityLabel={`${tile.label}, ${tile.value}`}
        >
          <TileIcon tile={tile} few={few} />
          <View style={few ? s.tileWordsFew : s.tileWords}>
            <Text style={[s.tileLabel, few && s.tileLeft]} {...fit}>
              {tile.label}
            </Text>
            <Text style={[s.tileValue, small && s.tileValueSmall, few && s.tileLeft]} {...fit}>
              {tile.value}
            </Text>
          </View>
        </PressableScale>
      ))}
    </View>
  );
}

const TILE_ICON = 22;

function TileIcon({ tile, few }: { tile: DockTile; few: boolean }) {
  const t = useTokens();
  const theme = useUIStore((st) => st.theme);
  if (tile.type) return <AmenityIcon type={tile.type} size={TILE_ICON} color={amenityGlyph(tile.type, theme).color} />;
  if (tile.key === 'list') return few ? <StageSign /> : <Sign name="list" size={TILE_ICON} color={t.colors.text.primary} />;
  const sharing = tile.value === TILE_VALUE.sharing;
  return <FestieIcon name="crew" size={TILE_ICON} color={sharing ? t.colors.live.text : t.colors.accent.aqua} />;
}

/** The arch of a stage. The shared signs have none. */
function StageSign() {
  const t = useTokens();
  return (
    <Svg width={TILE_ICON} height={TILE_ICON} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Path
        d="M3 20V7a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v13M3 17h18"
        fill="none"
        stroke={t.colors.text.primary}
        strokeWidth={SIGN_STROKE}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

interface MapLineProps {
  line: DockLine;
  besideSos: boolean;
  onAct: OnAct;
}

/** The colour at the left of the line: the stage of the next set, a call for help, or a meeting. */
function useLineRail(line: DockLine): string | null {
  const t = useTokens();
  const stage = useStageInk(line.color);
  if (line.kind === 'sos') return t.colors.accent.coralStrong;
  if (line.kind === 'meeting') return t.colors.accent.aqua;
  return line.kind === 'next' ? stage : null;
}

const spoken = ({ cap, lead, title, sub }: DockLine) => [cap, lead, title, sub].filter(Boolean).join(', ');

/** Lines about a set or a meeting. A long name may be cut, but words that the app wrote take a second row. */
const NAMED = new Set<DockLine['kind']>(['next', 'meeting']);

/** The one line under the tiles: the first thing that is true, in three short rows. */
export function MapLine({ ref, line, besideSos, onAct }: MapLineProps & { ref?: Ref<HostInstance> }) {
  const t = useTokens();
  const s = useStyles();
  const large = useLargeText();
  const rail = useLineRail(line);
  const { act, cap, lead, title, sub, urgent } = line;
  const rows = large || !NAMED.has(line.kind) ? 2 : 1;
  return (
    <View style={besideSos && s.besideSos}>
      <PressableScale
        ref={ref}
        testID="map-line"
        style={s.line}
        pressedScale={0.98}
        onPress={() => act && onAct(act)}
        disabled={!act}
        accessibilityRole={act ? 'button' : 'text'}
        accessibilityLabel={spoken(line)}
      >
        {rail ? <Rail color={rail} /> : null}
        <View style={s.lineWords}>
          <Text style={s.small} numberOfLines={2} maxFontSizeMultiplier={LINE_CAP}>
            {cap && lead ? `${cap}, ` : cap}
            {lead ? <Text style={[s.lead, urgent && s.urgent]}>{lead}</Text> : null}
          </Text>
          <Text style={s.lineTitle} numberOfLines={rows} maxFontSizeMultiplier={LINE_CAP}>
            {title}
          </Text>
          {sub ? (
            <Text style={s.small} numberOfLines={rows} maxFontSizeMultiplier={LINE_CAP}>
              {sub}
            </Text>
          ) : null}
        </View>
        {line.kind === 'save' ? (
          <Sign name="download" size={t.iconSize.md} color={t.colors.accent.aqua} />
        ) : act ? (
          <Sign name="chevron-right" size={t.iconSize.sm} color={t.colors.text.muted} />
        ) : null}
      </PressableScale>
    </View>
  );
}

/** Text grows to twice its size. Past that the dock would cover the map it is about. */
const LINE_CAP = 2;

/** Lines whose title and note say nothing without each other: "Get directions", or who calls for help. They take two rows. */
const TWO_ROWS = new Set<DockLine['kind']>(['sos', 'location', 'far']);

/** The same line in one row, for the smallest phones. `last` puts it under the list, beside SOS. */
export function MapSlimLine({ line, besideSos, last = false, onAct }: MapLineProps & { last?: boolean }) {
  const s = useStyles();
  const rail = useLineRail(line);
  const { act, lead, title, urgent } = line;
  const two = TWO_ROWS.has(line.kind);
  const note = lead ?? (two ? line.cap : null);
  const rows = NAMED.has(line.kind) ? 1 : 2;
  // Only words that stay in one row fit into the strip of the handle.
  const strip = rows === 1 || line.kind === 'now';
  return (
    <View style={[besideSos && s.besideSos, last ? s.slimLast : strip && s.slimFirst]}>
      <PressableScale
        testID="map-line"
        style={s.slim}
        pressedScale={0.98}
        onPress={() => act && onAct(act)}
        disabled={!act}
        accessibilityRole={act ? 'button' : 'text'}
        accessibilityLabel={spoken(line)}
      >
        {rail ? <Rail color={rail} short /> : null}
        <View style={two ? s.slimTwo : s.slimWords}>
          <Text style={s.slimTitle} numberOfLines={rows} maxFontSizeMultiplier={SLIM_CAP}>
            {title}
          </Text>
          {note ? (
            <Text style={[s.small, s.slimNote, urgent && s.urgent]} numberOfLines={rows} maxFontSizeMultiplier={SLIM_CAP}>
              {note}
            </Text>
          ) : null}
        </View>
      </PressableScale>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  besideSos: {
    paddingRight: SOS_ROOM,
  },
  tiles: {
    flexDirection: 'row',
    marginBottom: 2,
  },
  tilesBesideSos: {
    paddingRight: TILE_SOS_ROOM,
    marginLeft: -TILE_OUTDENT,
  },
  six: {
    gap: 2,
  },
  // They share the spare width, so a centred word always has more room than it measured. They never push each other out.
  tile: {
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 52,
    minHeight: 62,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingHorizontal: 2,
    borderRadius: t.radii.default,
  },
  tileSlim: {
    minWidth: 44,
    paddingHorizontal: 0,
  },
  tileFew: {
    flexBasis: 0,
    minHeight: 52,
    flexDirection: 'row',
    gap: 10,
  },
  tileThird: {
    flexBasis: 0,
  },
  tileSix: {
    minHeight: 66,
  },
  tileWords: {
    alignSelf: 'stretch',
  },
  tileWordsFew: {
    flexShrink: 1,
  },
  tileLabel: {
    ...typeStyle('caption', 500),
    color: t.colors.text.secondary,
    textAlign: 'center',
  },
  tileValue: {
    ...typeStyle('numeral', 600),
    color: t.colors.text.primary,
    textAlign: 'center',
  },
  tileValueSmall: typeStyle('caption', 600, { tabular: true }),
  tileLeft: {
    textAlign: 'left',
  },
  line: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: t.spacing[1],
    paddingVertical: 7,
    borderRadius: t.radii.default,
  },
  lineWords: {
    flex: 1,
    minWidth: 0,
  },
  small: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  lead: {
    ...typeStyle('caption', 600),
    color: t.colors.text.primary,
  },
  urgent: {
    color: t.colors.accent.amber,
  },
  lineTitle: {
    ...typeStyle('body', 600),
    lineHeight: 20,
    color: t.colors.text.primary,
  },
  // Up into the strip of the handle, which stays on top.
  slimFirst: {
    marginTop: -14,
  },
  slimLast: {
    minHeight: 64,
    justifyContent: 'center',
  },
  slim: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: t.spacing[1],
  },
  slimWords: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  slimTwo: {
    flex: 1,
    flexDirection: 'column-reverse',
  },
  slimTitle: {
    ...typeStyle('label', 600, { brandFace: true }),
    color: t.colors.text.primary,
    flexShrink: 1,
  },
  slimNote: {
    flexShrink: 1,
  },
}));
