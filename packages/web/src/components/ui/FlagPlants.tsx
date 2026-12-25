import { useLayoutEffect, useRef } from 'react';
import {
  CLOTH_PATH,
  FLAG_GROUND,
  FLAG_PLANTS,
  FLAG_PLANTS_EASING,
  FLAG_PLANTS_VIEWBOX,
  FLAG_RING_WIDTH,
  POLE_PATH,
  type FlagMove,
} from '@festie/shared/brand/flagPlants';
import { prefersReducedMotion } from '../../lib/reducedMotion';
import { cn } from '../../lib/utils';

const { cx, cy, rx, ry, fillOpacity } = FLAG_GROUND;

function play(el: SVGElement | null, move: FlagMove, scale: 'scale' | 'scaleX' | 'scaleY', fades = false): Animation | undefined {
  const last = move.values.length - 1;
  return el?.animate(
    move.values.map((value, i) => ({
      transform: `${scale}(${value})`,
      offset: i === 0 ? 0 : i === last ? 1 : move.peak,
      ...(fades && { opacity: 1 - i / last }),
    })),
    // Backwards: a part that waits for its turn is not there yet. Nothing is held after the end, so the still flag stays.
    { delay: move.at, duration: move.ms, easing: FLAG_PLANTS_EASING.css, fill: 'backwards' },
  );
}

/** A part that scales around its own fixed point: SVG scales around 0,0, so the point moves there and back. */
function Part({ move, name, children }: { move: FlagMove; name: string; children: React.ReactNode }) {
  const [x, y] = move.origin;
  return (
    <g transform={`translate(${x} ${y})`}>
      <g data-part={name}>
        <g transform={`translate(${-x} ${-y})`}>{children}</g>
      </g>
    </g>
  );
}

/**
 * The flag plants itself once, in half a second, for something the person just did. Use it only when you arrived, joined
 * a crew, packed everything, shared a day or settled all money. Load it with the page that needs it: it is not part of
 * the first script. Decorative, and nothing waits for it.
 */
export default function FlagPlants({ className }: { className?: string }) {
  const ref = useRef<SVGSVGElement>(null);
  useLayoutEffect(() => {
    const svg = ref.current;
    if (!svg || typeof svg.animate !== 'function' || prefersReducedMotion()) return undefined;
    const part = (name: string) => svg.querySelector<SVGElement>(`[data-part=${name}]`);
    const moves = [
      play(part('ring'), FLAG_PLANTS.ring, 'scale', true),
      play(part('ground'), FLAG_PLANTS.ground, 'scale'),
      play(part('pole'), FLAG_PLANTS.pole, 'scaleY'),
      play(part('cloth'), FLAG_PLANTS.cloth, 'scaleX'),
    ];
    return () => moves.forEach((move) => move?.cancel());
  }, []);
  return (
    <svg
      ref={ref}
      viewBox={FLAG_PLANTS_VIEWBOX}
      aria-hidden="true"
      focusable="false"
      // The two heights are FLAG_PLANTS_HEIGHT and FLAG_PLANTS_HEIGHT_SMALL.
      className={cn('h-[120px] w-auto max-w-full text-accent-aqua [@media(max-height:700px)]:h-[72px]', className)}
    >
      <Part move={FLAG_PLANTS.ground} name="ground">
        <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="currentColor" fillOpacity={fillOpacity} />
      </Part>
      <g transform={`translate(${cx} ${cy})`}>
        <ellipse data-part="ring" rx={rx} ry={ry} fill="none" stroke="currentColor" strokeWidth={FLAG_RING_WIDTH} opacity="0" />
      </g>
      <Part move={FLAG_PLANTS.pole} name="pole">
        <path d={POLE_PATH} fill="currentColor" />
      </Part>
      <Part move={FLAG_PLANTS.cloth} name="cloth">
        <path d={CLOTH_PATH} fill="currentColor" />
      </Part>
    </svg>
  );
}
