import type { ReactNode } from 'react';
import { pictureFor, type IllustrationName } from '@festie/shared/illustrations/meta';
import Button from './Button';
import Picture from './Picture';
import { cn } from '../../lib/utils';

interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description?: string;
  cta?: {
    label: string;
    onClick: () => void;
  };
  /** The state, drawn as its picture instead of the icon. `loadError` also makes the block an alert, with or without the picture. */
  illustration?: IllustrationName;
  secondaryCta?: {
    label: string;
    onClick: () => void;
  };
  className?: string;
  /** For a section that shares a screen with others: words and buttons, with no picture and no 200px floor. A caller's own icon stays. */
  compact?: boolean;
  /** Heading level of the title. Defaults to 2; a page with no other content passes 1. */
  headingLevel?: 1 | 2 | 3 | 4;
}

export default function EmptyState({
  icon,
  title,
  description,
  cta,
  illustration,
  secondaryCta,
  className,
  compact = false,
  headingLevel = 2,
}: EmptyStateProps) {
  const Heading = `h${headingLevel}` as const;
  return (
    <div
      // A load error appears when a tab finishes loading; announce it.
      role={illustration === 'loadError' ? 'alert' : undefined}
      className={cn(
        // R21: Container with flex centering.
        // Vertical padding scales with viewport so the empty state stays
        // proportionate in tight panels (crew/picks) and roomy on desktop.
        // className can still override (e.g. festival-mode's compact slot).
        'empty-state flex flex-col items-center justify-center gap-4 py-4 sm:py-6 px-6 text-center',
        compact ? 'min-h-0' : 'min-h-[200px]',
        className,
      )}
    >
      <div className="flex flex-col items-center gap-4 w-full">
        {illustration && !compact ? (
          <Picture name={pictureFor(illustration)} />
        ) : (
          icon && (
            <div className="flex justify-center">
              <div className="text-text-secondary [&_svg]:w-12 [&_svg]:h-12">{icon}</div>
            </div>
          )
        )}

        <Heading className="type-title font-semibold text-text-primary text-balance">{title}</Heading>

        {description && (
          <p className="text-sm text-text-secondary max-w-[280px] text-pretty">{description}</p>
        )}

        {(cta || secondaryCta) && (
          <div className="flex flex-wrap items-center justify-center gap-3">
            {cta && (
              <Button variant="primary" size="md" onClick={cta.onClick}>
                {cta.label}
              </Button>
            )}
            {secondaryCta && (
              <Button
                variant="secondary"
                size="md"
                onClick={secondaryCta.onClick}
              >
                {secondaryCta.label}
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
