import type { SelectHTMLAttributes } from 'react';
import { cn } from '../../lib/utils';
import { fieldBase } from './fieldStyles';

/** Native select with the shared field look. Name it with a <label htmlFor> or aria-label. */
export default function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cn(fieldBase, className)} />;
}
