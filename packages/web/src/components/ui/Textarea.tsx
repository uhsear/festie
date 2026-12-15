import type { TextareaHTMLAttributes } from 'react';
import { cn } from '../../lib/utils';
import { fieldBase } from './fieldStyles';

/** Multi-line field with the shared field look. Name it with a <label htmlFor> or aria-label. */
export default function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cn(fieldBase, className)} />;
}
