import { Text, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { MAP_NOTE } from '@festie/shared/constants/mapCopy';
import type { MapDockModel } from '@festie/shared/utils/mapDock';
import { useHeaderTopInset } from '../../contexts/TopBannerContext';
import { makeStyles, typeScaleCap, typeStyle, useTokens } from '../../hooks/useTokens';
import DisplayWords from '../DisplayWords';
import IconButton from '../IconButton';
import InboxBell from '../InboxBell';
import Sign from '../Sign';
import { LiveSpot } from './MapParts';

interface MapHeaderProps {
  /** The festival. */
  name: string;
  status: MapDockModel['status'];
  shape: MapDockModel['shape'];
  /** The list is open, so its button closes it. */
  listOpen: boolean;
  onList: () => void;
  /** The space the header takes from the top of the screen, without its fade. */
  onHeight: (height: number) => void;
}

/** How far the ground of the header fades out over the map. */
const FADE = 26;

/** The festival's name over the map, with the list and the bell. On a wide screen it is a plate over the panel. */
export default function MapHeader({ name, status, shape, listOpen, onList, onHeight }: MapHeaderProps) {
  const s = useStyles();
  const top = useHeaderTopInset();
  const panel = shape.form === 'panel';
  const nameStyle = shape.form === 'compact' ? s.nameSmall : s.name;
  // The app says "Offline" in one row over every screen, so this line is only for your own share.
  const sharing = status?.kind === 'sharing' ? status.text : null;
  const onLayout = ({ nativeEvent: { layout } }: LayoutChangeEvent) => onHeight(Math.round(layout.y + layout.height));
  return (
    <View
      style={panel ? [s.plate, { top: top + 8, width: shape.panelWidth ?? undefined }] : [s.bar, { paddingTop: top + 2 }]}
      onLayout={onLayout}
    >
      {panel ? null : <Fade />}
      <View style={s.words}>
        <Text style={nameStyle} numberOfLines={2} maxFontSizeMultiplier={typeScaleCap('display-lg')} accessibilityRole="header">
          <DisplayWords text={name} fontSize={nameStyle.fontSize} />
        </Text>
        {sharing ? (
          <View style={s.status}>
            <LiveSpot />
            <Text style={s.statusText} maxFontSizeMultiplier={1.3}>{sharing}</Text>
          </View>
        ) : null}
      </View>
      {panel ? null : (
        <IconButton
          sign={(size, color) => <Sign name="list" size={size} color={color} />}
          label={listOpen ? MAP_NOTE.showLess : MAP_NOTE.openList}
          accessibilityState={{ expanded: listOpen }}
          onPress={onList}
        />
      )}
      <InboxBell />
    </View>
  );
}

function Fade() {
  const t = useTokens();
  const s = useStyles();
  const ground = t.colors.bg.primary;
  return (
    <View style={s.fade} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id="mapHeaderFade" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={ground} stopOpacity={1} />
            <Stop offset="1" stopColor={ground} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#mapHeaderFade)" />
      </Svg>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  bar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[1],
    paddingLeft: t.spacing[4],
    paddingRight: t.spacing[2],
    backgroundColor: t.colors.bg.primary,
  },
  plate: {
    position: 'absolute',
    left: t.spacing[3],
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[1],
    paddingLeft: t.spacing[4],
    paddingRight: t.spacing[1],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.edge,
    backgroundColor: t.colors.bg.card,
  },
  fade: {
    position: 'absolute',
    top: '100%',
    left: 0,
    right: 0,
    height: FADE,
  },
  words: {
    flex: 1,
    minWidth: 0,
    paddingVertical: t.spacing[1],
  },
  name: {
    ...typeStyle('display-sm'),
    color: t.colors.text.primary,
  },
  nameSmall: {
    ...typeStyle('card-name'),
    color: t.colors.text.primary,
  },
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  statusText: {
    ...typeStyle('caption', 400, { tabular: true }),
    color: t.colors.text.secondary,
    flexShrink: 1,
  },
}));
