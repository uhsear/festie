import EmptyState from '../ui/EmptyState';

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
 * The one error layout shared by every boundary: a heading, one sentence and one button, as every other failed
 * load looks. Boundaries differ only in the copy and the action they pass in.
 */
export default function ErrorState({ heading, description, action, headingLevel, 'aria-label': ariaLabel }: ErrorStateProps) {
  return (
    <EmptyState
      illustration="loadError"
      title={heading}
      description={description}
      cta={action}
      headingLevel={headingLevel}
      aria-label={ariaLabel}
      className="h-full"
    />
  );
}
