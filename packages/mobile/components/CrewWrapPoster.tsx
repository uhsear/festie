import { View, Text, StyleSheet } from 'react-native';
import { POSTER } from '@festie/shared/tokens';
import { LOVED_COLUMN_LABEL, bothLovedLabel, crewPosterContent, lovedShareLabel, overlapText, posterTextSize } from '@festie/shared/utils';
import { posterFont } from '../hooks/useTokens';
import type {
  CrewWrapOverlapPair,
  CrewWrapSeenTogether,
  CrewWrapMemberSummary,
  CrewWrapData,
} from '@festie/shared/types';
import { posterLine } from './wrap/PosterDominant';
import PosterFrame from './wrap/PosterFrame';

const { colors: C, font: F, layout: L } = POSTER;

// Re-export the shared types so existing importers (e.g. app/wrap.tsx) keep
// importing `CrewWrapData` from this component module unchanged.
export type { CrewWrapOverlapPair, CrewWrapSeenTogether, CrewWrapMemberSummary, CrewWrapData };

interface Props {
  crewName: string;
  festivalName: string;
  wrap: CrewWrapData;
  showMoney: boolean;
  byline?: string | null;
}

/**
 * Fixed 1080x1920 (9:16) crew-recap poster on the shared PosterFrame, rendered
 * off-screen and captured to a PNG via react-native-view-shot. Literal pixel
 * sizes from POSTER; text ignores the OS font size (documented exception to the
 * typeStyle() rule). Degrades gracefully on empty crews.
 */
export default function CrewWrapPoster({ crewName, festivalName, wrap, showMoney, byline }: Props) {
  const overlap = wrap.topOverlap && overlapText(wrap.topOverlap);
  const { dominant, spotlight, stats, seenTogether } = crewPosterContent(wrap, { showMoney });

  return (
    <PosterFrame festivalName={festivalName} kicker={crewName} title={dominant} byline={byline}>
      {wrap.setsSeenTogether.length > 0 ? (
        <View style={s.columns}>
          <Text allowFontScaling={false} style={s.detail}>Set</Text>
          <Text allowFontScaling={false} style={s.detail}>{LOVED_COLUMN_LABEL}</Text>
        </View>
      ) : null}
      {!showMoney && spotlight ? <SetRow label={spotlight.label} name={spotlight.value} count={spotlight.sub} /> : null}
      {seenTogether.length > 0 ? (
        <View>
          {seenTogether.map((set) => (
            <SetRow key={set.setId} name={set.artist} count={lovedShareLabel(set.count, wrap.memberCount)} />
          ))}
        </View>
      ) : null}

      {overlap && wrap.topOverlap ? (
        <View style={s.section}>
          <Text allowFontScaling={false} style={s.detail}>Closest taste: {bothLovedLabel(wrap.topOverlap.shared)}</Text>
          <Text allowFontScaling={false} style={[s.pair, posterLine(posterTextSize(overlap.value, L.bodyWidth, F.pair, F.longCrewName))]} numberOfLines={1}>
            {overlap.value}
          </Text>
        </View>
      ) : null}

      {stats.map((cell) => (
        <View key={cell.label} style={[s.section, s.stat]}>
          <Text allowFontScaling={false} style={s.statValue}>{cell.value}</Text>
          <Text allowFontScaling={false} style={s.detail}>{cell.label.toLowerCase()}</Text>
        </View>
      ))}
      {showMoney && spotlight ? (
        <View style={s.spender}>
          <Text allowFontScaling={false} style={[s.detail, s.spenderName]} numberOfLines={1}>{`${spotlight.label}: ${spotlight.value}`}</Text>
          <Text allowFontScaling={false} style={s.detail}>{spotlight.sub}</Text>
        </View>
      ) : null}
    </PosterFrame>
  );
}

function SetRow({ label, name, count }: { label?: string; name: string; count: string }) {
  return (
    <View style={s.row}>
      <View style={s.rowInfo}>
        {label ? <Text allowFontScaling={false} style={s.detail}>{label}</Text> : null}
        <Text allowFontScaling={false} style={[s.name, posterLine(posterTextSize(name, L.countNameWidth, F.crewName, F.longCrewName))]} numberOfLines={2}>
          {name}
        </Text>
      </View>
      <Text allowFontScaling={false} style={s.count}>{count}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  detail: { ...posterFont(400), fontSize: F.detail, lineHeight: POSTER.detailLine, color: C.secondary },
  columns: { flexDirection: 'row', justifyContent: 'space-between' },
  row: { flexDirection: 'row', alignItems: 'center', gap: L.columnGap, minHeight: L.crewRowMin, paddingVertical: L.crewRowPad },
  rowInfo: { flex: 1 },
  name: { ...posterFont(700), color: C.text },
  count: { ...posterFont(700), fontSize: F.count, color: C.accent },
  section: { marginTop: L.sectionGap },
  pair: { ...posterFont(POSTER.weight, true), color: C.text },
  stat: { flexDirection: 'row', alignItems: 'baseline', gap: L.columnGap },
  spender: { flexDirection: 'row', gap: 10 },
  spenderName: { flexShrink: 1 },
  statValue: { ...posterFont(POSTER.weight, true), ...posterLine(F.stat), color: C.text },
});
