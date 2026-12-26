import type { CSSProperties } from 'react';
import { FESTIE_ICON_VIEWBOX, festieIconParts } from '@festie/shared/brand/icons';
import { PRIORITY_SYMBOLS, type PrioritySymbolKey } from '@festie/shared/constants';
import { LOCKSCREEN_MARK_ICON, LOCKSCREEN_MARK_STROKE, LOCKSCREEN_MARK_U } from '@festie/shared/utils';
import type { LockscreenGridPage, LockscreenPicture, LockscreenPictures } from '@festie/shared/utils';
import { POSTER_LINE } from '@festie/shared/utils/posterType';
import ScheduleImagePoster from './ScheduleImagePoster';

const CLASH = "'Clash Display', system-ui, sans-serif";
const GROTESK = "'Space Grotesk', system-ui, sans-serif";

function PickMark({ icon, size, color, style }: { icon: PrioritySymbolKey; size: string; color: string; style?: CSSProperties }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox={FESTIE_ICON_VIEWBOX}
      fill={color}
      stroke={color}
      strokeWidth={LOCKSCREEN_MARK_STROKE}
      strokeLinejoin="round"
      style={{ flex: 'none', ...style }}
      aria-hidden="true"
    >
      {festieIconParts(LOCKSCREEN_MARK_ICON[icon]).map((part) => (
        <path key={part.d} {...part} />
      ))}
    </svg>
  );
}

/** One lock-screen image: the shared flag picture and, for a full day or chosen stages, the grid on top of it. */
export default function LockscreenPoster({ model, page }: { model: LockscreenPictures; page: LockscreenPicture }) {
  return (
    <ScheduleImagePoster model={page.poster}>
      {page.grid && <GridBody body={page.grid} model={model} />}
    </ScheduleImagePoster>
  );
}

/** Every box is absolutely positioned in `u` (1% of the image width) from the shared model. */
function GridBody({ body, model }: { body: LockscreenGridPage; model: LockscreenPictures }) {
  const { palette: c, sideU } = model;
  const U = model.width / 100;
  const px = (n: number) => `${n * U}px`;
  const abs = (x: number, y: number, w?: number, h?: number): CSSProperties => ({
    position: 'absolute',
    left: px(x),
    top: px(y),
    ...(w !== undefined && { width: px(w) }),
    ...(h !== undefined && { height: px(h) }),
  });
  return (
    <div style={{ position: 'absolute', inset: 0, fontFamily: GROTESK, color: c.text }}>
      {body.columns.map((col) => (
        <div
          key={col.stageId}
          style={{
            // One height for every name, so the dots stand on one line when a long name is smaller.
            ...abs(col.x, body.headerY, col.width, POSTER_LINE * body.labelSizeU),
            display: 'flex',
            alignItems: 'center',
            gap: px(0.9),
            fontSize: px(col.sizeU),
            fontWeight: 700,
            color: col.text,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
          }}
        >
          <i style={{ flex: 'none', width: px(1.4), height: px(1.4), borderRadius: '50%', backgroundColor: col.mark }} />
          {col.short}
        </div>
      ))}
      {body.hours.map((h) => (
        <div key={h.y}>
          <div
            style={{
              ...abs(sideU, h.y, 100 - 2 * sideU),
              borderTop: `${px(0.1)} ${h.dashed ? 'dashed' : 'solid'} ${c.border}`,
            }}
          />
          <div style={{ ...abs(sideU, h.y + 0.3), fontSize: px(body.labelSizeU), lineHeight: 1.1, fontWeight: 600, color: c.muted }}>
            {h.label}
          </div>
        </div>
      ))}
      {body.blocks.map((b) => {
        const padY = px(Math.max(b.textPadU, b.ringU));
        const borderL = b.picked ? 0 : 0.8;
        return (
          <div
            key={`${b.setId}-${b.carryOver ? 'c' : 'n'}`}
            style={{
              ...abs(b.x, b.y, b.width, b.height),
              boxSizing: 'border-box',
              overflow: 'hidden',
              padding: `${padY} ${px(b.width - (b.textX - b.x) - b.textWidth)} ${padY} ${px(b.textX - b.x - borderL)}`,
              borderRadius: px(0.8),
              ...(b.carryOver && { borderTopLeftRadius: 0, borderTopRightRadius: 0 }),
              backgroundColor: b.fill,
              borderLeft: b.picked ? undefined : `${px(0.8)} solid ${b.edge}`,
              color: b.ink,
              boxShadow: b.ringU ? `inset 0 0 0 ${px(b.ringU)} ${b.ring ? c.text : b.outline}` : undefined,
            }}
          >
            {b.timeShown && (
              <div style={{ display: 'flex', alignItems: 'center', gap: px(0.5), fontSize: px(body.labelSizeU), fontWeight: 600, whiteSpace: 'nowrap', lineHeight: 1.1 }}>
                {b.priority === 'must' && <PickMark icon={PRIORITY_SYMBOLS.must.icon} size={px(LOCKSCREEN_MARK_U.time)} color={b.ink} />}
                {b.time}
              </div>
            )}
            <div
              style={{
                fontFamily: CLASH,
                fontWeight: b.picked ? 700 : 600,
                fontSize: px(b.artistSizeU),
                lineHeight: 1.1,
                whiteSpace: 'nowrap',
              }}
            >
              {b.artistLines.map((line, n) => (
                <div key={n}>{line}</div>
              ))}
            </div>
            {b.picked && b.priority && b.priority !== 'must' && (
              <PickMark
                icon={PRIORITY_SYMBOLS[b.priority].icon}
                size={px(LOCKSCREEN_MARK_U.corner)}
                color={b.ink}
                style={{ position: 'absolute', top: px(0.5), right: px(0.6) }}
              />
            )}
          </div>
        );
      })}
      {body.notes.map((n) => (
        <div key={n.n} style={{ ...abs(n.x, n.y, n.width), color: c.text2, fontWeight: 500, whiteSpace: 'nowrap' }}>
          {n.lines.map((line, i) => (
            <div key={i} style={{ height: px(body.noteRowU), fontSize: px(body.noteSizeU), lineHeight: 1.1 }}>
              {line}
            </div>
          ))}
        </div>
      ))}
      {body.notes.length === 0 && body.showLegend && (
        <div
          style={{
            ...abs(body.legendX, body.legendY, body.legendWidth),
            display: 'flex',
            justifyContent: 'center',
            gap: px(1.6),
            fontSize: px(body.labelSizeU),
            lineHeight: 1.1,
            color: c.text2,
            fontWeight: 500,
            whiteSpace: 'nowrap',
          }}
        >
          {body.legend.map(
            ({ mark, word }) =>
              mark !== 'square' && (
                <span key={word} style={{ display: 'flex', alignItems: 'center', gap: px(0.7) }}>
                  <PickMark icon={mark} size={px(LOCKSCREEN_MARK_U.legend)} color={c.text2} />
                  {word}
                </span>
              ),
          )}
        </div>
      )}
    </div>
  );
}
