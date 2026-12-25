import type { ElementType, HTMLAttributes, LabelHTMLAttributes, ReactNode } from 'react';
import { cn } from '../../lib/utils';

type Props = (HTMLAttributes<HTMLElement> & LabelHTMLAttributes<HTMLLabelElement>) & {
  as?: ElementType;
  /** A quiet button at the right end, for example "See all". */
  action?: ReactNode;
};

const WORDS = 'm-0 text-[length:var(--font-size-14)] font-semibold leading-[1.35] text-text-secondary';

/**
 * The one label above a group. Sentence case, so a user-supplied crew name is never shouted.
 * It stands 24 below what is above it. In a column with a gap, pass the rest as `mt-*` (a gap of 16 leaves `mt-2`).
 */
export default function SectionLabel({ as: Tag = 'h3', action, className, ...rest }: Props) {
  // The label of one field stands in its form, which has its own spaces.
  const space = Tag === 'label' ? 'mb-2' : 'mt-6 mb-2';
  if (!action) return <Tag className={cn(WORDS, space, className)} {...rest} />;
  return (
    <div className={cn('flex min-h-11 items-center justify-between gap-3', space, className)}>
      <Tag className={cn(WORDS, 'min-w-0 [overflow-wrap:anywhere]')} {...rest} />
      {action}
    </div>
  );
}
