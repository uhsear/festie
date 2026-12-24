import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { POSTER } from '@festie/shared/tokens';
import type { WrapCard } from '@festie/shared/types';
import { posterTextSize, wrapPosterKicker } from '@festie/shared/utils';
import { RATING_IONICON } from '../../lib/ratingIcon';
import { posterFont } from '../../hooks/useTokens';
import { posterLine } from './PosterDominant';
import PosterFrame from './PosterFrame';

interface Props {
  card: WrapCard;
  festivalName: string;
  byline?: string | null;
  handle?: string | null;
}

const { colors: C, font: F, layout: L } = POSTER;

/** One Wrap card drawn in the shared poster frame: the title on the flag, then at most five rows with a stage-colour rail. Fixed-pixel artwork (see PosterFrame). */
export default function WrapCardPoster({ card, festivalName, byline, handle }: Props) {
  const { dominant } = card;
  const top = card.kind === 'top';
  const rows = card.rows?.slice(0, L.maxRows) ?? [];
  return (
    <PosterFrame
      festivalName={festivalName}
      kicker={wrapPosterKicker(card.kind)}
      title={{ value: dominant?.value, label: dominant && !top ? dominant.label : card.headline }}
      byline={byline}
      handle={handle}
    >
      {card.sub && !top ? (
        <Text allowFontScaling={false} style={[s.detail, s.sub]} numberOfLines={rows.length > 0 ? 1 : 3}>{card.sub}</Text>
      ) : null}
      {card.stats?.length ? (
        <View style={s.stats}>
          {card.stats.map((stat) => (
            <View key={stat.label} style={s.stat}>
              <Text allowFontScaling={false} style={s.statValue} numberOfLines={1}>{stat.value}</Text>
              <Text allowFontScaling={false} style={s.detail}>{stat.label.toLowerCase()}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {rows.map((row, i) => {
        const facts = [row.time, row.secondary].filter(Boolean).join(' · ');
        const nameWidth = row.badge ? L.countNameWidth : L.nameWidth;
        return (
          <View key={`${row.primary}-${i}`} style={s.row}>
            <View style={[s.rail, row.stageColor ? { backgroundColor: row.stageColor } : null]} />
            <View style={s.rowInfo}>
              <Text allowFontScaling={false} style={[s.artist, posterLine(posterTextSize(row.primary, nameWidth, F.name, F.longName))]} numberOfLines={2}>
                {row.primary}
              </Text>
              {facts ? <Text allowFontScaling={false} style={s.detail} numberOfLines={1}>{facts}</Text> : null}
            </View>
            {row.rating ? <Ionicons name={RATING_IONICON[row.rating] ?? 'trophy'} size={L.iconSize} color={C.accent} /> : null}
            {row.badge ? <Text allowFontScaling={false} style={s.badge}>{row.badge}</Text> : null}
          </View>
        );
      })}
      {card.quote ? (
        <View style={s.quote}>
          <Text allowFontScaling={false} style={s.quoteText} numberOfLines={9}>{card.quote.text}</Text>
          <Text allowFontScaling={false} style={[s.detail, s.quoteBy]} numberOfLines={2}>{card.quote.by}</Text>
        </View>
      ) : null}
    </PosterFrame>
  );
}

const s = StyleSheet.create({
  detail: { ...posterFont(400), fontSize: F.detail, lineHeight: POSTER.detailLine, color: C.secondary },
  sub: { marginBottom: L.subGap },
  stats: { flexDirection: 'row', marginTop: 18, marginBottom: 40 },
  stat: { flex: 1 },
  statValue: { ...posterFont(POSTER.weight, true), ...posterLine(F.stat), color: C.text },
  row: { flexDirection: 'row', alignItems: 'center', gap: L.columnGap, height: L.rowHeight },
  rail: { width: L.railWidth, height: L.railHeight, borderRadius: L.railWidth / 2, backgroundColor: C.rail },
  rowInfo: { flex: 1 },
  artist: { ...posterFont(POSTER.weight), color: C.text },
  badge: { ...posterFont(POSTER.weight), fontSize: F.count, color: C.accent },
  quote: { marginTop: 34 },
  quoteText: { ...posterFont(400), fontSize: F.quote, lineHeight: Math.round(F.quote * 1.3), color: C.text },
  quoteBy: { marginTop: 20 },
});
