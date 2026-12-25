import { memo, type ReactNode } from 'react';
import { View, Text } from 'react-native';
import type { TextStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { FESTIE_ICON_VIEWBOX, festieIconParts, festieNameArt } from '@festie/shared/brand';
import { colors, colorsDaylight } from '@festie/shared/tokens';
import type { PosterModel, PosterText } from '@festie/shared/utils/dayPoster';
import { POSTER_FACES, POSTER_LINE, baselineEm, spaced, type PosterFace } from '@festie/shared/utils/posterType';
import { posterFont } from '../hooks/useTokens';

/** Stroke of the pick and clash icons that carry no width of their own. */
const ICON_STROKE = 2.4;
const FAMILIES = Object.fromEntries(
  Object.entries(POSTER_FACES).map(([face, { family, weight }]) => [face, posterFont(weight, family === 'clash').fontFamily]),
) as Record<PosterFace, string>;
/** Where `x` is in the text box. Every box is as wide as the picture, so a phone that measures a line too narrow cannot cut it. */
const ANCHOR = { left: 0, center: 50, right: 100 } as const;

const textStyle = (t: PosterText, u: number): TextStyle => ({
  position: 'absolute',
  left: (t.x - ANCHOR[t.align ?? 'left']) * u,
  width: 100 * u,
  textAlign: t.align ?? 'left',
  top: (t.base - baselineEm(t.face) * t.s) * u,
  fontFamily: FAMILIES[t.face],
  fontSize: t.s * u,
  lineHeight: t.s * u * POSTER_LINE,
  includeFontPadding: false,
  fontVariant: t.face === 'time' ? ['tabular-nums'] : undefined,
  color: t.fill,
});

interface Props {
  model: PosterModel;
  /**
   * Points per model pixel. 1 lays the image out at its pixel size in points.
   * Previews pass a small value: on Android a full-size Svg is a bitmap of
   * density x pixels and crashes with "trying to draw too large".
   * The capture copy passes 1 / PixelRatio so iOS snapshots it at the device
   * scale without exceeding its 8192 px limit.
   */
  pointScale?: number;
  /** Goes on top, for the grid of a full day. */
  children?: ReactNode;
}

/**
 * Draws one exported picture from the shared model: lock screen, Story or print. The model decides every position,
 * so nothing here does. The native twin of the web ScheduleImagePoster, captured with react-native-view-shot.
 * Fixed-pixel image: text ignores the OS font size (documented exception to the typeStyle() rule).
 */
function ScheduleImagePoster({ model, pointScale = 1, children }: Props) {
  const { sheet, logo } = model;
  const u = (model.width * pointScale) / 100;
  const width = 100 * u;
  const name = festieNameArt(logo.ink === 'daylight' ? colorsDaylight : colors);
  return (
    <View style={{ width, height: model.height * pointScale, backgroundColor: model.ground, overflow: 'hidden' }}>
      {sheet ? <View style={{ position: 'absolute', left: 0, right: 0, top: sheet.y * u, bottom: 0, backgroundColor: sheet.color }} /> : null}
      {/* The cloth goes in pieces, because Android fails on one tall Svg. "none" lets each piece fill its box after it is rounded to whole pixels.
          react-native-svg cuts its width and height to whole points, which left black lines between the pieces: minWidth and minHeight keep the true size. */}
      {model.windows.map((w) => (
        <Svg
          key={w.y}
          width={width}
          height={w.h * u}
          viewBox={`0 ${w.y} 100 ${w.h}`}
          preserveAspectRatio="none"
          style={{ position: 'absolute', left: 0, top: w.y * u, minWidth: width, minHeight: w.h * u }}
        >
          {model.paths.map((p) => (
            <Path key={p.d} fill={p.fill} d={p.d} />
          ))}
        </Svg>
      ))}
      {model.bars.map((b) => (
        <View
          key={b.y}
          style={{ position: 'absolute', left: b.x * u, top: b.y * u, width: b.w * u, height: b.h * u, borderRadius: b.w * u, backgroundColor: b.color }}
        />
      ))}
      {model.icons.map((i) => (
        <Svg
          key={`${i.x} ${i.y}`}
          width={i.s * u}
          height={i.s * u}
          viewBox={FESTIE_ICON_VIEWBOX}
          style={{ position: 'absolute', left: i.x * u, top: i.y * u, minWidth: i.s * u, minHeight: i.s * u }}
        >
          {festieIconParts(i.icon).map((part) => (
            <Path
              key={part.d}
              fill={i.solid ? i.color : 'none'}
              stroke={i.color}
              strokeWidth={ICON_STROKE}
              strokeLinejoin="round"
              strokeLinecap="round"
              {...part}
            />
          ))}
        </Svg>
      ))}
      {model.texts.map((t) => (
        <Text key={`${t.x} ${t.base} ${t.t}`} allowFontScaling={false} numberOfLines={1} ellipsizeMode="clip" style={textStyle(t, u)}>
          {spaced(t.t, t.face)}
        </Text>
      ))}
      <Svg
        width={logo.width * u}
        height={logo.height * u}
        viewBox={name.viewBox}
        style={{ position: 'absolute', left: logo.x * u, top: logo.y * u, minWidth: logo.width * u, minHeight: logo.height * u }}
        accessibilityLabel="Festie"
      >
        {name.parts.map((part) => (
          <Path key={part.d} fill={logo.ink === 'one' ? colors.text.onLightAccent : part.fill} d={part.d} />
        ))}
      </Svg>
      {children}
    </View>
  );
}

// About a hundred views: a tap on a choice must not draw them again before the new picture is ready.
export default memo(ScheduleImagePoster);
