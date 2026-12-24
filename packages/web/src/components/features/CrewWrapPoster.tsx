import type {
  CrewWrapOverlapPair,
  CrewWrapSeenTogether,
  CrewWrapMemberSummary,
  CrewWrapData,
} from '@festie/shared/types';
import { POSTER } from '@festie/shared/tokens';
import { LOVED_COLUMN_LABEL, bothLovedLabel, crewPosterContent, lovedShareLabel, overlapText, posterTextSize } from '@festie/shared/utils';
import { clampLines } from '../wrap/PosterDominant';
import PosterFrame from '../wrap/PosterFrame';

// Re-export the shared types so existing importers (e.g. routes/wrap.tsx) keep
// importing `CrewWrapData` from this component module unchanged.
export type { CrewWrapOverlapPair, CrewWrapSeenTogether, CrewWrapMemberSummary, CrewWrapData };

interface Props {
  crewName: string;
  festivalName: string;
  wrap: CrewWrapData;
  showMoney: boolean;
  byline?: string | null;
}

const { font, colors, layout, line, detailLine } = POSTER;
const CLASH = "'Clash Display', system-ui, sans-serif";

/** One line with an ellipsis, as on mobile, so a long pair or name never pushes the rows into the footer. */
const oneLine = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } as const;
const detail = { fontSize: font.detail, lineHeight: `${detailLine}px`, color: colors.secondary } as const;

/**
 * Fixed-dimension 1080×1920 crew recap poster, a crew-scoped sibling of WrapCardPoster on
 * the same PosterFrame. Every field degrades gracefully — an empty or single-member crew
 * shows fallbacks rather than blanks or NaN.
 */
export default function CrewWrapPoster({ crewName, festivalName, wrap, showMoney, byline }: Props) {
  const { dominant, spotlight, stats, seenTogether } = crewPosterContent(wrap, { showMoney });
  const overlap = wrap.topOverlap && overlapText(wrap.topOverlap);

  return (
    <PosterFrame festivalName={festivalName} kicker={crewName} title={dominant} byline={byline}>
      {wrap.setsSeenTogether.length > 0 && (
        <div style={{ ...detail, display: 'flex', justifyContent: 'space-between' }}>
          <span>Set</span>
          <span>{LOVED_COLUMN_LABEL}</span>
        </div>
      )}
      {!showMoney && spotlight && <SetRow label={spotlight.label} name={spotlight.value} count={spotlight.sub} />}
      {seenTogether.map((s) => (
        <SetRow key={s.setId} name={s.artist} count={lovedShareLabel(s.count, wrap.memberCount)} />
      ))}

      {overlap && wrap.topOverlap && (
        <div style={{ marginTop: layout.sectionGap }}>
          <div style={detail}>Closest taste: {bothLovedLabel(wrap.topOverlap.shared)}</div>
          <div style={{ fontFamily: CLASH, fontSize: posterTextSize(overlap.value, layout.bodyWidth, font.pair, font.longCrewName), fontWeight: POSTER.weight, lineHeight: line, ...oneLine }}>
            {overlap.value}
          </div>
        </div>
      )}

      {stats.map((t) => (
        <div key={t.label} style={{ marginTop: layout.sectionGap, display: 'flex', alignItems: 'baseline', gap: layout.columnGap }}>
          <div style={{ fontFamily: CLASH, fontSize: font.stat, fontWeight: POSTER.weight, lineHeight: line }}>{t.value}</div>
          <div style={detail}>{t.label.toLowerCase()}</div>
        </div>
      ))}
      {showMoney && spotlight && (
        <div style={{ ...detail, display: 'flex', gap: 10 }}>
          <span style={{ minWidth: 0, ...oneLine }}>{`${spotlight.label}: ${spotlight.value}`}</span>
          <span style={{ flexShrink: 0 }}>{spotlight.sub}</span>
        </div>
      )}
    </PosterFrame>
  );
}

function SetRow({ label, name, count }: { label?: string; name: string; count: string }) {
  return (
    <div
      data-poster="row"
      style={{ display: 'flex', alignItems: 'center', gap: layout.columnGap, minHeight: layout.crewRowMin, padding: `${layout.crewRowPad}px 0`, boxSizing: 'border-box' }}
    >
      <div style={{ flex: 1, minWidth: 0 }}>
        {label && <div style={detail}>{label}</div>}
        <div
          style={{ fontSize: posterTextSize(name, layout.countNameWidth, font.crewName, font.longCrewName), fontWeight: POSTER.weight, lineHeight: line, ...clampLines(2) }}
        >
          {name}
        </div>
      </div>
      <div style={{ fontSize: font.count, fontWeight: POSTER.weight, color: colors.accent, flexShrink: 0 }}>{count}</div>
    </div>
  );
}
