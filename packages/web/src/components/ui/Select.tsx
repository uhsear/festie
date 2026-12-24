import type { SelectHTMLAttributes } from 'react';
import { cn } from '../../lib/utils';
import { inputBase } from '../../lib/styles';

/** Native select with the shared field look. Name it with a <label htmlFor> or aria-label. */
export default function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  // pr-8 keeps the text clear of the arrow that base.css draws; a caller's px-* would remove it, so use pl-*.
  return <select {...props} className={cn(inputBase, 'pr-8', className)} />;
}
