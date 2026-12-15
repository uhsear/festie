import type { ElementType, HTMLAttributes, LabelHTMLAttributes } from 'react';
import { cn } from '../../lib/utils';

type Props = (HTMLAttributes<HTMLElement> & LabelHTMLAttributes<HTMLLabelElement>) & { as?: ElementType };

/** The one section-label role of the set sheet. Sentence case, so a user-supplied crew name is never shouted. */
export default function SectionLabel({ as: Tag = 'h3', className, ...rest }: Props) {
  return <Tag className={cn('type-caption m-0 mb-2 font-semibold text-text-secondary', className)} {...rest} />;
}
