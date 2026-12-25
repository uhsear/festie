import type { ReactNode } from 'react';
import { View, Text, type TextStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { FESTIE_ICON_VIEWBOX, festieIconParts } from '@festie/shared/brand';
import { POSTER_FACES, POSTER_LINE, baselineEm, spaced, type PosterFace } from '@festie/shared/utils/posterType';
import type { SharePoster } from '@festie/shared/utils/sharePoster';
import { posterFont } from '../../hooks/useTokens';
import PosterLockup from './PosterLockup';

const FONTS = Object.fromEntries(
  Object.entries(POSTER_FACES).map(([face, { family, weight }]) => [face, posterFont(weight, family === 'clash')]),
) as Record<PosterFace, ReturnType<typeof posterFont>>;

const textStyle = (t: SharePoster['texts'][number], u: number): TextStyle => ({
  position: 'absolute',
  // Every box is as wide as the picture, so a phone that measures a line too narrow cannot cut it.
  left: (t.align === 'right' ? t.x - 100 : t.x) * u,
  width: 100 * u,
  textAlign: t.align ?? 'left',
  top: (t.base - baselineEm(t.face) * t.s) * u,
  ...FONTS[t.face],
  fontSize: t.s * u,
  lineHeight: t.s * u * POSTER_LINE,
  includeFontPadding: false,
  color: t.fill,
});

interface Props {
  model: SharePoster;
  /**
   * Points per model pixel. 1 lays the picture out at its pixel size in points, for the capture. A preview passes a
   * small value: on Android each Svg is a bitmap of its size times the density, so a full-size preview costs much memory.
   */
  pointScale?: number;
  /** Goes on top, at the same scale. */
  children?: ReactNode;
}

/**
 * Draws one share picture from the shared model: a Wrap card, the Crew Wrap or the QR poster. The model decides every
 * position, so nothing here does. The native twin of the web PosterFrame, captured with react-native-view-shot.
 * Fixed-pixel picture: text ignores the OS font size (documented exception to the typeStyle() rule).
 */
export default function PosterFrame({ model, pointScale = 1, children }: Props) {
  const { logo } = model;
  const u = (model.width * pointScale) / 100;
  return (
    <View style={{ width: 100 * u, height: model.height * pointScale, backgroundColor: model.ground, overflow: 'hidden' }}>
      {/* The cloth goes in pieces, because Android fails on one tall Svg. "none" lets each piece fill its box after it is rounded to whole pixels. */}
      {model.windows.map((w) => (
        <Svg
          key={w.y}
          width={100 * u}
          height={w.h * u}
          viewBox={`0 ${w.y} 100 ${w.h}`}
          preserveAspectRatio="none"
          style={{ position: 'absolute', left: 0, top: w.y * u }}
        >
          {model.paths.map((p) => (
            <Path key={p.d} fill={p.fill} d={p.d} />
          ))}
        </Svg>
      ))}
      {model.icons.map((i) => (
        <Svg key={`${i.x} ${i.y}`} width={i.s * u} height={i.s * u} viewBox={FESTIE_ICON_VIEWBOX} style={{ position: 'absolute', left: i.x * u, top: i.y * u }}>
          {festieIconParts(i.icon).map((part) => (
            <Path key={part.d} fill={i.color} stroke={i.color} strokeWidth={2} strokeLinejoin="round" {...part} />
          ))}
        </Svg>
      ))}
      {model.texts.map((t) => (
        <Text key={`${t.x} ${t.base} ${t.t}`} allowFontScaling={false} numberOfLines={1} ellipsizeMode="clip" style={textStyle(t, u)}>
          {spaced(t.t, t.face)}
        </Text>
      ))}
      <View style={{ position: 'absolute', left: logo.x * u, top: logo.y * u }}>
        <PosterLockup height={logo.height * u} oneInk />
      </View>
      {children}
    </View>
  );
}
