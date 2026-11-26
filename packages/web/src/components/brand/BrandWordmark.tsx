import { FESTIE_WORDMARK_PATH, FESTIE_WORDMARK_VIEWBOX } from '@festie/shared/brand';
import { colors, colorsDaylight } from '@festie/shared/tokens';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { AUTH_COPY } from '@festie/shared/constants';
import { cn } from '../../lib/utils';
import BrandMark from './BrandMark';

interface BrandWordmarkProps {
  /** Mark size in px, drawn beside the wordmark. Omit when the screen shows a large mark elsewhere. */
  markSize?: number;
  /** Wordmark height in px. The capitals fill 71 percent of it. It is the same at every breakpoint. */
  height?: number;
  /** Element for the name. Auth screens use `h1`. */
  as?: 'span' | 'h1';
  className?: string;
}

const [, , VB_W, VB_H] = FESTIE_WORDMARK_VIEWBOX.split(' ').map(Number) as [number, number, number, number];

/**
 * The FESTIE wordmark (OD-15): the kit's drawn capitals in house-light text, one rendering at every
 * breakpoint. The name is drawn as a path, so the element carries screen-reader text instead.
 */
export default function BrandWordmark({ markSize, height = 28, as: Tag = 'span', className }: BrandWordmarkProps) {
  const theme = useUIStore((s) => s.theme);
  const fill = (theme === 'daylight' ? colorsDaylight : colors).text.primary;
  return (
    <span className="inline-flex items-center gap-2">
      {markSize && <BrandMark size={markSize} />}
      <Tag data-testid="brand-wordmark" className={cn('inline-flex leading-none', className)}>
        <span className="sr-only">{AUTH_COPY.wordmark}</span>
        <svg
          width={(height * VB_W) / VB_H}
          height={height}
          viewBox={FESTIE_WORDMARK_VIEWBOX}
          aria-hidden="true"
          focusable="false"
        >
          <path fill={fill} d={FESTIE_WORDMARK_PATH} />
        </svg>
      </Tag>
    </span>
  );
}
