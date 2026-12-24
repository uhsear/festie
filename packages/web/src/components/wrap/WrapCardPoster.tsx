import { Trophy } from 'lucide-react';
import { POSTER } from '@festie/shared/tokens';
import type { WrapCard } from '@festie/shared/types';
import { posterTextSize, wrapPosterKicker } from '@festie/shared/utils';
import { RATING_META } from '../../lib/ratingIcon';
import { clampLines } from './PosterDominant';
import PosterFrame from './PosterFrame';

interface Props {
  card: WrapCard;
  festivalName: string;
  byline?: string | null;
  handle?: string | null;
}

const { font, colors, layout, line, detailLine } = POSTER;
const ellipsis = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } as const;
const detail = { fontSize: font.detail, lineHeight: `${detailLine}px`, color: colors.secondary } as const;

/** One Wrap card on the 1080x1920 poster frame: the title on the flag, then at most five rows with a stage-colour rail. */
export default function WrapCardPoster({ card, festivalName, byline, handle }: Props) {
  const { dominant } = card;
  const top = card.kind === 'top';
  const rows = card.rows?.slice(0, layout.maxRows) ?? [];
  return (
    <PosterFrame
      festivalName={festivalName}
      kicker={wrapPosterKicker(card.kind)}
      title={{ value: dominant?.value, label: dominant && !top ? dominant.label : card.headline }}
      byline={byline}
      handle={handle}
    >
      {card.sub && !top && <div style={{ ...detail, marginBottom: layout.subGap, ...clampLines(rows.length > 0 ? 1 : 3) }}>{card.sub}</div>}

      {card.stats && (
        <div style={{ margin: '18px 0 40px', display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)' }}>
          {card.stats.map((t) => (
            <div key={t.label}>
              <div style={{ fontFamily: "'Clash Display', system-ui, sans-serif", fontSize: font.stat, fontWeight: POSTER.weight, lineHeight: line }}>{t.value}</div>
              <div style={detail}>{t.label.toLowerCase()}</div>
            </div>
          ))}
        </div>
      )}

      {rows.map((row, i) => {
        const Icon = row.rating ? (RATING_META[row.rating]?.Icon ?? Trophy) : null;
        const facts = [row.time, row.secondary].filter(Boolean).join(' · ');
        return (
          <div key={`${row.primary}-${i}`} data-poster="row" style={{ display: 'flex', alignItems: 'center', gap: layout.columnGap, height: layout.rowHeight }}>
            <div style={{ width: layout.railWidth, height: layout.railHeight, borderRadius: layout.railWidth / 2, background: row.stageColor ?? colors.rail, flexShrink: 0 }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div
                style={{
                  fontSize: posterTextSize(row.primary, row.badge ? layout.countNameWidth : layout.nameWidth, font.name, font.longName),
                  fontWeight: POSTER.weight,
                  lineHeight: line,
                  ...clampLines(2),
                }}
              >
                {row.primary}
              </div>
              {facts && <div style={{ ...detail, ...ellipsis }}>{facts}</div>}
            </div>
            {Icon && <Icon size={layout.iconSize} color={colors.accent} aria-hidden="true" />}
            {row.badge && <div style={{ fontSize: font.count, fontWeight: POSTER.weight, color: colors.accent, flexShrink: 0 }}>{row.badge}</div>}
          </div>
        );
      })}

      {card.quote && (
        <div style={{ marginTop: 34 }}>
          <div style={{ fontSize: font.quote, lineHeight: 1.3, ...clampLines(9) }}>{card.quote.text}</div>
          <div style={{ ...detail, marginTop: 20, ...clampLines(2) }}>{card.quote.by}</div>
        </div>
      )}
    </PosterFrame>
  );
}
