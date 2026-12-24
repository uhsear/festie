import { FESTIE_ICON_VIEWBOX, festieIconParts, type FestieIconName } from '@festie/shared/brand';
import { cn } from '../../lib/utils';

interface FestieIconProps {
  name: FestieIconName;
  /** The solid cut, for a selected or picked state. */
  solid?: boolean;
  /** Overrides the app-wide weight, which base.css sets. */
  strokeWidth?: number;
  className?: string;
}

/** One of Festie's own icons in the current colour, decorative (pair it with a label). */
export default function FestieIcon({ name, solid = false, strokeWidth, className }: FestieIconProps) {
  return (
    <svg
      viewBox={FESTIE_ICON_VIEWBOX}
      fill={solid ? 'currentColor' : 'none'}
      fillRule="evenodd"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn('festie-icon', className)}
      style={{ strokeWidth }}
      data-icon={name}
      aria-hidden="true"
    >
      {festieIconParts(name, solid).map((part) => (
        <path key={part.d} {...part} />
      ))}
    </svg>
  );
}
