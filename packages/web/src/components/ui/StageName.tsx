import { resolveStageColor } from '@festie/shared/utils/stageColor';
import { cn } from '../../lib/utils';

interface StageRailProps {
  color?: string | null;
  className?: string;
}

/** The colour of a stage as an upright rail. Alone it is the `lead` of a Row, as high as the row. Decorative: name the stage. */
export function StageRail({ color, className }: StageRailProps) {
  return (
    <span
      aria-hidden="true"
      className={cn('w-1 shrink-0 self-stretch rounded-full', className)}
      style={{ backgroundColor: resolveStageColor(color, 'var(--color-text-muted)') }}
    />
  );
}

interface StageNameProps {
  color?: string | null;
  name: string;
  /** sm: 14px, md: 16px. */
  size?: 'sm' | 'md';
  className?: string;
}

/** A stage: its colour as a rail, its name in text ink. */
export default function StageName({ color, name, size = 'sm', className }: StageNameProps) {
  return (
    <span
      className={cn(
        'inline-flex min-w-0 max-w-full items-start gap-2 font-normal leading-[1.35] text-text-primary [overflow-wrap:anywhere]',
        size === 'md' ? 'text-[length:var(--font-size-16)]' : 'text-[length:var(--font-size-14)]',
        className,
      )}
    >
      {/* 1em high on the middle of the first line. */}
      <span className="flex h-[1.35em] shrink-0 items-center">
        <StageRail color={color} className="h-[1em]" />
      </span>
      {name}
    </span>
  );
}
