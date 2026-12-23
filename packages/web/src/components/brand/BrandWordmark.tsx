import { festieNameArt } from '@festie/shared/brand';
import { colors, colorsDaylight } from '@festie/shared/tokens';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { AUTH_COPY } from '@festie/shared/constants';
import { cn } from '../../lib/utils';

interface BrandWordmarkProps {
  /** Draw the large name, where the flag flies over the E. Only at 200 px wide and more. */
  display?: boolean;
  /** Drawing height in px. The capitals fill 70 percent of it (51 percent with `display`). It is the same at every breakpoint. */
  height?: number;
  /** Element for the name. Auth screens use `h1`. */
  as?: 'span' | 'h1';
  className?: string;
}

/**
 * The FESTIE name: the flag is the F, then the letters, one rendering at every breakpoint. The name is
 * drawn as paths, so the element carries screen-reader text instead.
 */
export default function BrandWordmark({ display, height = 28, as: Tag = 'span', className }: BrandWordmarkProps) {
  const theme = useUIStore((s) => s.theme);
  const art = festieNameArt(theme === 'daylight' ? colorsDaylight : colors, display);
  return (
    <Tag data-testid="brand-wordmark" className={cn('inline-flex leading-none', className)}>
      <span className="sr-only">{AUTH_COPY.wordmark}</span>
      <svg width={height * art.aspect} height={height} viewBox={art.viewBox} aria-hidden="true" focusable="false">
        {art.parts.map((part) => (
          <path key={part.d} fill={part.fill} d={part.d} />
        ))}
      </svg>
    </Tag>
  );
}
