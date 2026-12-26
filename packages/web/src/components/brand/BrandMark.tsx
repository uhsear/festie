import { festieMarkPath, FESTIE_MARK_VIEWBOX } from '@festie/shared/brand';
import { colors, colorsDaylight } from '@festie/shared/tokens';
import { useUIStore } from '@festie/shared/stores/uiStore';

/**
 * The Festie mark (the flag), drawn inline from the shared path data in the active theme's accent. Under
 * 32 px it draws the small master. Decorative. Use it only where no name is shown: the flag is in the name.
 */
export default function BrandMark({ size, className }: { size: number; className?: string }) {
  const theme = useUIStore((s) => s.theme);
  const palette = theme === 'daylight' ? colorsDaylight : colors;
  return (
    <svg
      data-testid="brand-mark"
      width={size}
      height={size}
      viewBox={FESTIE_MARK_VIEWBOX}
      aria-hidden="true"
      focusable="false"
      className={className ?? 'shrink-0'}
    >
      <path className="forced-colors:fill-[CanvasText]" fill={palette.accent.aqua} d={festieMarkPath(size)} />
    </svg>
  );
}
