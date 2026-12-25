import type { ReactNode } from 'react';
import { clashWords } from '@festie/shared/utils/facts';
import { cn } from '../../lib/utils';
import { ClashMark } from './ClashHatch';

interface ClashNoteProps {
  /** Length of the overlap. Without it the line says only "Clash". */
  minutes?: number | null;
  /** The set it overlaps with. */
  withName?: string;
  onPress?: () => void;
  /** Other words, for example a tight change. */
  children?: ReactNode;
  className?: string;
}

/** Two picks overlap: three bars and the words, no box. */
export default function ClashNote({ minutes, withName, onPress, children, className }: ClashNoteProps) {
  const look = cn(
    'inline-flex max-w-full items-start gap-2 text-left text-[length:var(--font-size-14)] font-medium leading-[1.35] text-text-primary',
    onPress &&
      'min-h-11 cursor-pointer items-center rounded-full press-scale hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua',
    className,
  );
  const line = (
    <>
      <span aria-hidden="true" className="flex h-[1.35em] shrink-0 items-center">
        <ClashMark />
      </span>
      <span className="min-w-0 [overflow-wrap:anywhere]">{children ?? clashWords(minutes, withName)}</span>
    </>
  );
  return onPress ? (
    <button type="button" className={look} onClick={onPress}>
      {line}
    </button>
  ) : (
    <span className={look}>{line}</span>
  );
}
