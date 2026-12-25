import type { ReactNode } from 'react';
import { pictureFor, type IllustrationName } from '@festie/shared/illustrations/meta';
import Button from './Button';
import Picture from './Picture';
import { cn } from '../../lib/utils';

interface EmptyStateProps {
  /** Old prop that draws nothing. A state shows its picture or words only. */
  icon?: ReactNode;
  title: string;
  description?: string;
  cta?: {
    label: string;
    onClick: () => void;
  };
  /** The state, drawn as its picture. `loadError` has no picture and makes the block an alert. */
  illustration?: IllustrationName;
  /** A drawing of the caller in place of the picture, such as `<FlagPlants />`. */
  art?: ReactNode;
  secondaryCta?: {
    label: string;
    onClick: () => void;
  };
  /** One small line under the buttons. */
  help?: string;
  className?: string;
  /** For a section that shares a screen with others: small words and quiet buttons, with no picture and no 200px floor. */
  compact?: boolean;
  /** The person's own search or filter found nothing: words and one quiet button, with no picture. */
  filtered?: boolean;
  /** This state is a page of its own outside the tabs, such as a dead link: the title is one step larger. */
  page?: boolean;
  /** Heading level of the title. Defaults to 2; a page with no other content passes 1. */
  headingLevel?: 1 | 2 | 3 | 4;
}

export default function EmptyState({
  title,
  description,
  cta,
  illustration,
  art,
  secondaryCta,
  help,
  className,
  compact = false,
  filtered = false,
  page = false,
  headingLevel = 2,
}: EmptyStateProps) {
  const Heading = `h${headingLevel}` as const;
  const picture = illustration ? pictureFor(illustration) : null;
  const drawing = compact || filtered ? null : (art ?? (picture && <Picture name={picture} />));
  const quiet = compact || filtered;
  const size = quiet ? 'md' : 'lg';
  return (
    <div
      // A load error appears when a tab finishes loading; announce it.
      role={illustration === 'loadError' ? 'alert' : undefined}
      className={cn(
        // className can still override (e.g. festival-mode's compact slot). Safe: words that outgrow a low
        // window at large text start at its top, so a scroll reaches them all.
        'empty-state flex flex-col items-center justify-center-safe py-4 sm:py-6 px-6 text-center wrap-anywhere',
        compact ? 'min-h-0 gap-2' : 'min-h-[200px] gap-3',
        className,
      )}
      // The flag that plants itself needs its first 160 ms: a state with a drawing of the caller does not fade in.
      style={art && !quiet ? { animationName: 'none' } : undefined}
    >
      {drawing && <div className="mb-2 flex max-w-full justify-center">{drawing}</div>}

      <Heading
        className={cn(
          'max-w-full text-text-primary text-balance',
          // The caps keep a word whole at 200 % text in a narrow window: 32 px grows to 130 %, 24 px to 140 %.
          compact ? 'text-sm font-semibold' : page ? 'type-display-lg text-[length:min(2rem,41.6px)]' : 'type-heading text-[length:min(1.5rem,33.6px)]',
        )}
      >
        {title}
      </Heading>

      {description && (
        <p className={cn('max-w-[32ch] text-text-secondary text-pretty', compact ? 'text-sm' : 'text-base')}>{description}</p>
      )}

      {(cta || secondaryCta) && (
        <div className={cn('flex flex-wrap items-center justify-center gap-3', !compact && 'mt-2')}>
          {cta && (
            <Button variant={quiet ? 'quiet' : 'primary'} size={size} onClick={cta.onClick}>
              {cta.label}
            </Button>
          )}
          {secondaryCta && (
            <Button variant={quiet ? 'quiet' : 'secondary'} size={size} onClick={secondaryCta.onClick}>
              {secondaryCta.label}
            </Button>
          )}
        </div>
      )}

      {help && <p className="max-w-[40ch] text-sm text-text-secondary text-pretty">{help}</p>}
    </div>
  );
}
