import { View, Text, StyleSheet } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { POSTER as POSTER_TOKENS } from '@festie/shared/tokens';
import { schedulePosterLayout } from '@festie/shared/utils';
import { posterFont } from '../hooks/useTokens';
import PosterLockup from './wrap/PosterLockup';
import type { ScheduleImageModel, SchedulePosterFormat } from '@festie/shared/utils';

interface Props {
  model: ScheduleImageModel;
  format: SchedulePosterFormat;
}

const type = ({ size, line }: { size: number; line: number }) => ({ fontSize: size, lineHeight: line });

/**
 * Fixed-size picks poster (story or A4 print), rendered off-screen and captured to a PNG with
 * react-native-view-shot. The native twin of the web ScheduleImagePoster: sizes, colours and
 * positions all come from schedulePosterLayout.
 * Fixed-pixel image: text ignores the OS font size (documented exception to the typeStyle() rule).
 */
export default function ScheduleImagePoster({ model, format }: Props) {
  const p = schedulePosterLayout(model, format);
  return (
    <View style={[s.poster, { width: p.width, height: p.height, backgroundColor: p.ground }]}>
      {/* Only as tall as the cloth: Android draws an Svg into one bitmap and fails on a full-size one. */}
      <Svg style={s.cloth} width={p.width} height={p.cloth.height}>
        <Path fill={p.cloth.color} d={p.cloth.path} />
      </Svg>
      <View style={[s.box, { top: p.title.top, left: p.left, width: p.rowWidth }]}>
        <Text allowFontScaling={false} style={[s.title, type(p.title), { color: p.cloth.ink }]} numberOfLines={1}>
          {model.title}
        </Text>
        <Text allowFontScaling={false} style={[s.bold, type(p.subtitle), { color: p.cloth.ink }]} numberOfLines={1}>
          {model.subtitle}
        </Text>
      </View>
      {p.rows.map((row) => {
        const detail = (
          <Text allowFontScaling={false} style={[s.regular, type(row.detailText), { color: p.muted }]}>
            {row.stage}
            <Text allowFontScaling={false} style={[s.bold, { color: row.priorityColor }]}>
              {row.priority}
            </Text>
          </Text>
        );
        return (
          <View
            key={row.setId}
            style={[
              s.box,
              s.row,
              { top: row.top, left: p.left, width: p.rowWidth, height: row.height, gap: p.columnGap },
              p.rule ? { borderBottomWidth: 1, borderBottomColor: p.rule } : null,
            ]}
          >
            <View
              style={{ width: p.barWidth, height: row.barHeight, borderRadius: p.barWidth / 2, backgroundColor: row.barColor }}
            />
            <Text
              allowFontScaling={false}
              style={[s.bold, s.time, type(p.time), { width: p.time.width, color: p.ink }]}
              numberOfLines={1}
            >
              {row.time}
            </Text>
            <View style={s.info}>
              <Text allowFontScaling={false} style={[s.bold, type(row.nameText), { color: p.ink }]}>
                {row.name}
                {row.inline ? <> {detail}</> : null}
              </Text>
              {row.inline ? null : detail}
            </View>
          </View>
        );
      })}
      <View
        style={[
          s.box,
          s.row,
          { left: p.left, bottom: p.footer.bottom, width: p.rowWidth, height: p.footer.height, gap: p.footer.gap },
        ]}
      >
        <Text allowFontScaling={false} style={[s.regular, s.info, type(p.footer), { color: p.muted }]}>
          {model.footer}
        </Text>
        <PosterLockup height={p.footer.nameHeight} palette={p.palette} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  poster: { overflow: 'hidden' },
  cloth: { position: 'absolute', top: 0, left: 0 },
  box: { position: 'absolute' },
  row: { flexDirection: 'row', alignItems: 'center' },
  title: posterFont(POSTER_TOKENS.weight, true),
  bold: posterFont(700),
  regular: posterFont(400),
  time: { fontVariant: ['tabular-nums'] },
  info: { flex: 1 },
});
