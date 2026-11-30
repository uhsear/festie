import { festieMarkParts, FESTIE_MARK_VIEWBOX } from '@festie/shared/brand';
import { colors, colorsDaylight } from '@festie/shared/tokens';
import { useUIStore } from '@festie/shared/stores/uiStore';

/**
 * The Festie mark (Trail F), drawn inline from the shared path data in the active theme's token colours.
 * Under 32 px it draws the small master. Decorative: the wordmark or the surrounding link names the app.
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
      {festieMarkParts(palette, size).map((part) => (
        <path key={part.d} fill={part.fill} fillRule="evenodd" d={part.d} />
      ))}
    </svg>
  );
}
