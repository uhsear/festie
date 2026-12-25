/**
 * GuideRowArrow.tsx: the small arrow and the distance at the end of a place in "Where to?". Display only.
 * It turns with the phone, so the list already points before anybody picks a place.
 */
import { useState } from 'react';
import { Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { ARROW_PATH, ARROW_ROUND } from '@festie/shared/brand/arrowFlag';
import { distanceLabel, holdDistance, type Units } from '@festie/shared/utils/guideWords';
import { makeStyles, typeStyle, useTokens, MAX_FONT_SCALE } from '../../hooks/useTokens';

export interface GuideWay {
  distanceM: number;
  /** Degrees from straight ahead, clockwise, in steps of 5. Null while the direction is not sure: then no arrow shows. */
  offDeg: number | null;
  /** You stand in this area. */
  inside: boolean;
}

export const INSIDE_LABEL = 'You’re in it';

export default function GuideRowArrow({ way, units }: { way: GuideWay; units: Units }) {
  const t = useTokens();
  const styles = useStyles();
  const [shownM, setShownM] = useState(way.distanceM);
  const heldM = holdDistance(shownM, way.distanceM);
  if (!Object.is(heldM, shownM)) setShownM(heldM);
  return (
    <View style={styles.row}>
      {way.offDeg !== null && !way.inside ? (
        <View style={{ transform: [{ rotate: `${way.offDeg}deg` }] }}>
          <Svg width={t.iconSize.sm} height={t.iconSize.sm} viewBox="0 0 512 512">
            <Path d={ARROW_PATH} fill={t.colors.accent.aqua} stroke={t.colors.accent.aqua} strokeWidth={ARROW_ROUND} strokeLinejoin="round" />
          </Svg>
        </View>
      ) : null}
      <Text style={styles.distance} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {way.inside ? INSIDE_LABEL : distanceLabel(heldM, units)}
      </Text>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[1],
  },
  distance: {
    ...typeStyle('label', 600, { brandFace: true, tabular: true }),
    color: t.colors.text.secondary,
  },
}));
