import Button from '../ui/Button';

interface ErrorStateProps {
  heading: string;
  description: string;
  /** The one recovery action. */
  action: { label: string; onClick: () => void };
  /** Heading level; the full-page boundary passes 1. */
  headingLevel?: 1 | 2;
  'aria-label'?: string;
}

/**
 * The one error layout shared by every boundary: a heading, one sentence and one button. Boundaries differ only in the
 * copy and the action they pass in. It looks like EmptyState with a failed load, but it stands in the first script, so
 * it does not import EmptyState and its pictures.
 */
export default function ErrorState({ heading, description, action, headingLevel = 2, 'aria-label': ariaLabel }: ErrorStateProps) {
  const Heading = `h${headingLevel}` as const;
  return (
    <div
      className="flex h-full min-h-[200px] flex-col items-center justify-center-safe gap-3 px-6 py-4 text-center wrap-anywhere sm:py-6"
      role="alert"
      aria-label={ariaLabel}
    >
      <Heading className="type-heading max-w-full text-[length:min(1.5rem,33.6px)] text-text-primary text-balance">{heading}</Heading>
      <p className="max-w-[32ch] text-base text-text-secondary text-pretty">{description}</p>
      <Button size="lg" type="button" onClick={action.onClick} className="mt-2">
        {action.label}
      </Button>
    </div>
  );
}
