import { memo } from 'react';
import { View, Text } from 'react-native';
import type { TextStyle, ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { FESTIE_ICON_VIEWBOX, festieIconParts } from '@festie/shared/brand/icons';
import { PRIORITY_SYMBOLS, type PrioritySymbolKey } from '@festie/shared/constants';
import { LOCKSCREEN_MARK_ICON, LOCKSCREEN_MARK_STROKE, LOCKSCREEN_MARK_U } from '@festie/shared/utils';
import { POSTER_LINE } from '@festie/shared/utils/posterType';
import { posterFont } from '../hooks/useTokens';
import ScheduleImagePoster from './ScheduleImagePoster';
import type {
  LockscreenGridBlock,
  LockscreenGridPage,
  LockscreenPalette,
  LockscreenPicture,
  LockscreenPictures,
} from '@festie/shared/utils';

const CLASH_600 = posterFont(600, true).fontFamily as string;
const CLASH_700 = posterFont(700, true).fontFamily as string;
const GROTESK_500 = posterFont(500).fontFamily as string;
const GROTESK_600 = posterFont(600).fontFamily as string;
const GROTESK_700 = posterFont(700).fontFamily as string;

/** Line height 1.1 matches the model's row budget and the web renderer. */
const txt = (u: number, sizeU: number, family: string, color: string, extra?: TextStyle): TextStyle => ({
  fontSize: sizeU * u,
  lineHeight: sizeU * u * 1.1,
  fontFamily: family,
  color,
  ...extra,
});

function T(props: { style: TextStyle; children: React.ReactNode; lines?: number }) {
  return (
    <Text allowFontScaling={false} numberOfLines={props.lines} style={props.style}>
      {props.children}
    </Text>
  );
}

function PickMark({ icon, size, color, style }: { icon: PrioritySymbolKey; size: number; color: string; style?: ViewStyle }) {
  return (
    <Svg width={size} height={size} viewBox={FESTIE_ICON_VIEWBOX} style={{ ...style, minWidth: size, minHeight: size }}>
      {festieIconParts(LOCKSCREEN_MARK_ICON[icon]).map((part) => (
        <Path key={part.d} fill={color} stroke={color} strokeWidth={LOCKSCREEN_MARK_STROKE} strokeLinejoin="round" {...part} />
      ))}
    </Svg>
  );
}

interface Props {
  model: LockscreenPictures;
  /** One of `model.pages`. */
  page: LockscreenPicture;
  /** Points per model pixel (see ScheduleImagePoster). */
  pointScale?: number;
}

/**
 * One lock-screen image: the shared flag picture and, for a full day or chosen stages, the grid on top of it.
 * Matches the web LockscreenPoster.
 */
function LockscreenPoster({ model, page, pointScale = 1 }: Props) {
  const u = (model.width * pointScale) / 100;
  return (
    <ScheduleImagePoster model={page.poster} pointScale={pointScale}>
      {page.grid ? <GridBody body={page.grid} u={u} side={model.sideU * u} p={model.palette} /> : null}
    </ScheduleImagePoster>
  );
}

export default memo(LockscreenPoster);

/** Every box is absolutely positioned in `u` (1% of the image width) from the shared model. */
function GridBody({ body, u, side, p }: { body: LockscreenGridPage; u: number; side: number; p: LockscreenPalette }) {
  const label = body.labelSizeU;
  return (
    <>
      {body.columns.map((c) => (
        <View
          key={c.stageId}
          style={{
            position: 'absolute',
            left: c.x * u,
            width: c.width * u,
            top: body.headerY * u,
            // One height for every name, so the dots stand on one line when a long name is smaller.
            height: POSTER_LINE * label * u,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 0.9 * u,
            overflow: 'hidden',
          }}
        >
          <View style={{ width: 1.4 * u, height: 1.4 * u, borderRadius: 0.7 * u, backgroundColor: c.mark }} />
          <T style={txt(u, c.sizeU, GROTESK_700, c.text)} lines={1}>
            {c.short}
          </T>
        </View>
      ))}
      {body.hours.map((h) => (
        <View key={h.y} style={{ position: 'absolute', left: side, right: side, top: h.y * u }}>
          <View style={{ borderTopWidth: 0.1 * u, borderStyle: h.dashed ? 'dashed' : 'solid', borderColor: p.border }} />
          <T style={txt(u, label, GROTESK_600, p.muted, { marginTop: 0.3 * u })}>{h.label}</T>
        </View>
      ))}
      {body.blocks.map((b) => (
        <GridBlock key={`${b.setId}-${b.carryOver ? 'c' : 'n'}`} b={b} u={u} p={p} label={label} />
      ))}
      {body.notes.map((n) => (
        <View key={n.n} style={{ position: 'absolute', left: n.x * u, top: n.y * u, width: n.width * u }}>
          {n.lines.map((line, i) => (
            <Text key={i} allowFontScaling={false} numberOfLines={1} ellipsizeMode="clip" style={txt(u, body.noteSizeU, GROTESK_500, p.text2, { height: body.noteRowU * u })}>
              {line}
            </Text>
          ))}
        </View>
      ))}
      {body.notes.length === 0 && body.showLegend ? (
        <View
          style={{
            position: 'absolute',
            left: body.legendX * u,
            width: body.legendWidth * u,
            top: body.legendY * u,
            flexDirection: 'row',
            justifyContent: 'center',
            gap: 1.6 * u,
          }}
        >
          {body.legend.map(({ mark, word }) =>
            mark === 'square' ? null : (
              <View key={word} style={{ flexDirection: 'row', alignItems: 'center', gap: 0.7 * u }}>
                <PickMark icon={mark} size={LOCKSCREEN_MARK_U.legend * u} color={p.text2} />
                <T style={txt(u, label, GROTESK_500, p.text2)} lines={1}>
                  {word}
                </T>
              </View>
            ),
          )}
        </View>
      ) : null}
    </>
  );
}

function GridBlock({ b, u, p, label }: { b: LockscreenGridBlock; u: number; p: LockscreenPalette; label: number }) {
  const must = b.priority === 'must';
  const corner = b.picked && b.priority && !must ? PRIORITY_SYMBOLS[b.priority].icon : null;
  const ringColor = b.outline ?? (b.ring ? p.text : null);
  const ringW = b.ringU;
  const borderL = b.picked ? ringW : 0.8;
  // A border moves the content in here, so the padding is only what is left of the space above the text.
  const padY = Math.max(b.textPadU - ringW, 0) * u;
  return (
    <View
      style={{
        position: 'absolute',
        left: b.x * u,
        top: b.y * u,
        width: b.width * u,
        height: b.height * u,
        backgroundColor: b.fill,
        borderRadius: 0.8 * u,
        borderTopLeftRadius: b.carryOver ? 0 : 0.8 * u,
        borderTopRightRadius: b.carryOver ? 0 : 0.8 * u,
        borderWidth: ringW * u,
        borderColor: ringColor ?? undefined,
        borderLeftWidth: borderL * u,
        borderLeftColor: b.picked ? (ringColor ?? undefined) : b.edge,
        paddingTop: padY,
        paddingBottom: padY,
        paddingLeft: (b.textX - b.x - borderL) * u,
        paddingRight: (b.width - (b.textX - b.x) - b.textWidth - ringW) * u,
        overflow: 'hidden',
      }}
    >
      {b.timeShown ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 0.5 * u }}>
          {must ? <PickMark icon={PRIORITY_SYMBOLS.must.icon} size={LOCKSCREEN_MARK_U.time * u} color={b.ink} /> : null}
          <T style={txt(u, label, GROTESK_600, b.ink)} lines={1}>
            {b.time}
          </T>
        </View>
      ) : null}
      {/* As wide as the block, not as its text area: a line that draws a hair wider than its table keeps its last letter. */}
      {b.artistLines.map((line, n) => (
        <Text key={n} allowFontScaling={false} numberOfLines={1} ellipsizeMode="clip" style={txt(u, b.artistSizeU, b.picked ? CLASH_700 : CLASH_600, b.ink, { width: b.width * u })}>
          {line}
        </Text>
      ))}
      {corner ? (
        <PickMark icon={corner} size={LOCKSCREEN_MARK_U.corner * u} color={b.ink} style={{ position: 'absolute', top: 0.5 * u, right: 0.6 * u }} />
      ) : null}
    </View>
  );
}
