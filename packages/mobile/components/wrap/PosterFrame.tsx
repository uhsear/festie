import { useState, type ReactNode } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { clothPath } from '@festie/shared/brand';
import { POSTER } from '@festie/shared/tokens';
import { inkOn, posterBand } from '@festie/shared/utils';
import { posterFont } from '../../hooks/useTokens';
import PosterDominant, { posterLine } from './PosterDominant';
import PosterLockup from './PosterLockup';

interface Props {
  festivalName: string;
  kicker: string;
  /** The big value and its label. A card with no value shows the label alone. */
  title: { value?: string; label: string };
  byline?: string | null;
  /** The "@name" that opens `byline`. The dates stay whole: they move under it when both do not fit, and only a handle wider than the line is cut. */
  handle?: string | null;
  children: ReactNode;
}

const { width: W, height: H, colors: C, font: F, layout: L, cloth } = POSTER;
const CLOTH_PATH = clothPath(cloth);

/**
 * Shared 1080x1920 share-poster frame: the title on a flag in the festival colour, a body that
 * starts at a fixed y, and a footer with the festival and the Festie name. Mirrors web PosterFrame,
 * and both place their boxes from POSTER.layout.
 * Fixed-pixel artwork: every Text turns off font scaling, the documented
 * exception to the typeStyle() rule, so the capture is the same at any OS font size.
 */
export default function PosterFrame({ festivalName, kicker, title, byline, handle, children }: Props) {
  const { colour } = posterBand(festivalName);
  const ink = inkOn(colour);
  // The byline whose dates wrapped under the handle: they drop their " · " and keep that line.
  const [stackedByline, setStackedByline] = useState<string | null>(null);
  const stacked = !!handle && stackedByline === byline;
  return (
    <View style={s.poster}>
      {/* Only as tall as the cloth: Android draws an Svg into one bitmap and fails on a full-size one. */}
      <Svg style={s.cloth} width={W} height={cloth.y + cloth.foot}>
        <Path fill={colour} d={CLOTH_PATH} />
      </Svg>
      <Text allowFontScaling={false} style={[s.kicker, { color: ink }]} numberOfLines={1}>{kicker}</Text>
      <PosterDominant {...title} ink={ink} />
      <View style={s.body}>{children}</View>
      <View style={s.footer}>
        <View style={s.names}>
          <Text
            allowFontScaling={false}
            style={[s.festival, posterLine(stacked || festivalName.length > L.festivalChars ? F.longFestival : F.festival)]}
            numberOfLines={2}
          >
            {festivalName}
          </Text>
          {byline ? (
            <View style={s.bylineRow}>
              {handle ? <Text allowFontScaling={false} style={[s.byline, s.handle]} numberOfLines={1}>{handle}</Text> : null}
              <Text
                allowFontScaling={false}
                style={[s.byline, stacked && s.ownLine]}
                numberOfLines={1}
                onLayout={(e) => { if (e.nativeEvent.layout.y > 0) setStackedByline(byline); }}
              >
                {byline.slice(handle?.length ?? 0).replace(stacked ? /^ · / : '', '')}
              </Text>
            </View>
          ) : null}
        </View>
        <View style={s.mark}>
          <PosterLockup height={L.markSize} />
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  poster: { width: W, height: H, backgroundColor: C.ground, overflow: 'hidden' },
  cloth: { position: 'absolute', top: 0, left: 0 },
  kicker: { ...posterFont(700), ...posterLine(F.kicker), position: 'absolute', top: L.kickerTop, left: L.left, width: L.titleWidth },
  body: { position: 'absolute', top: L.bodyTop, left: L.left, width: L.bodyWidth },
  footer: { position: 'absolute', left: L.left, bottom: L.footerBottom, width: L.bodyWidth, flexDirection: 'row', alignItems: 'flex-end', gap: L.footerGap },
  names: { flex: 1 },
  festival: { ...posterFont(POSTER.weight, true), color: C.text },
  bylineRow: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 8 },
  byline: { ...posterFont(400), fontSize: F.detail, lineHeight: POSTER.detailLine, color: C.secondary },
  handle: { flexShrink: 1 },
  ownLine: { width: '100%' },
  mark: { marginBottom: L.markInset, marginRight: L.markInset },
});
