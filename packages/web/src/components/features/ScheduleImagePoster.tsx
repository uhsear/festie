import { schedulePosterLayout } from '@festie/shared/utils';
import type { ScheduleImageModel, SchedulePosterFormat } from '@festie/shared/utils';
import { POSTER } from '@festie/shared/tokens';
import PosterLockup from '../wrap/PosterLockup';

const CLASH = "'Clash Display', system-ui, sans-serif";
const GROTESK = "'Space Grotesk', system-ui, sans-serif";
const ONE_LINE = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } as const;
const type = ({ size, line }: { size: number; line: number }) => ({ fontSize: size, lineHeight: `${line}px` });

/**
 * Sizes, colours and positions come from schedulePosterLayout, shared with the mobile poster. They are
 * literal values because html-to-image does not resolve CSS custom properties reliably.
 */
export default function ScheduleImagePoster({ model, format }: { model: ScheduleImageModel; format: SchedulePosterFormat }) {
  const p = schedulePosterLayout(model, format);
  return (
    <div
      style={{
        width: p.width,
        height: p.height,
        position: 'relative',
        backgroundColor: p.ground,
        color: p.ink,
        fontFamily: GROTESK,
        overflow: 'hidden',
      }}
    >
      <svg data-poster="cloth" width={p.width} height={p.cloth.height} style={{ position: 'absolute', top: 0, left: 0 }} aria-hidden="true">
        <path fill={p.cloth.color} d={p.cloth.path} />
      </svg>
      <div style={{ position: 'absolute', top: p.title.top, left: p.left, width: p.rowWidth, color: p.cloth.ink }}>
        <div style={{ ...type(p.title), fontFamily: CLASH, fontWeight: POSTER.weight, ...ONE_LINE }}>{model.title}</div>
        <div style={{ ...type(p.subtitle), fontWeight: 700, ...ONE_LINE }}>{model.subtitle}</div>
      </div>
      {p.rows.map((row) => {
        const detail = (
          <span style={{ ...type(row.detailText), fontWeight: 400, color: p.muted }}>
            {row.stage}
            <span style={{ fontWeight: 700, color: row.priorityColor }}>{row.priority}</span>
          </span>
        );
        return (
          <div
            key={row.setId}
            data-poster="row"
            style={{
              position: 'absolute',
              top: row.top,
              left: p.left,
              width: p.rowWidth,
              height: row.height,
              boxSizing: 'border-box',
              borderBottom: p.rule ? `1px solid ${p.rule}` : undefined,
              display: 'flex',
              alignItems: 'center',
              gap: p.columnGap,
            }}
          >
            <div
              style={{ width: p.barWidth, height: row.barHeight, borderRadius: p.barWidth / 2, backgroundColor: row.barColor, flexShrink: 0 }}
            />
            <div
              style={{ ...type(p.time), width: p.time.width, fontWeight: 700, fontVariantNumeric: 'tabular-nums', flexShrink: 0, whiteSpace: 'nowrap' }}
            >
              {row.time}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ ...type(row.nameText), fontWeight: 700, whiteSpace: 'pre-line' }}>
                {row.name}
                {row.inline && <> {detail}</>}
              </div>
              {!row.inline && <div style={type(row.detailText)}>{detail}</div>}
            </div>
          </div>
        );
      })}
      <div
        style={{
          position: 'absolute',
          left: p.left,
          bottom: p.footer.bottom,
          width: p.rowWidth,
          height: p.footer.height,
          display: 'flex',
          alignItems: 'center',
          gap: p.footer.gap,
        }}
      >
        <div style={{ ...type(p.footer), flex: 1, minWidth: 0, color: p.muted }}>{model.footer}</div>
        <PosterLockup height={p.footer.nameHeight} palette={p.palette} />
      </div>
    </div>
  );
}
