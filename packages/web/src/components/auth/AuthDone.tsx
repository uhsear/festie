import { useEffect, useRef, type ReactNode } from 'react';
import type { PictureName } from '@festie/shared/illustrations/meta';
import EmptyState from '../ui/EmptyState';

interface AuthDoneProps {
  picture: PictureName;
  title: string;
  line: string;
  /** The buttons, the filled one first: a large Button, or a Link with `buttonClasses({ size: 'lg' })`. */
  children: ReactNode;
}

/**
 * A page before the app that ends a task, such as "Check your email": picture, words and buttons in the middle.
 * What the person pressed is gone, so the focus moves to the words and a screen reader says them.
 */
export default function AuthDone({ picture, title, line, children }: AuthDoneProps) {
  const words = useRef<HTMLDivElement>(null);
  useEffect(() => words.current?.focus(), []);
  return (
    <div className="relative z-[1] flex w-full max-w-[420px] flex-1 flex-col items-center justify-center py-6">
      <div ref={words} tabIndex={-1} role="group" aria-label={`${title}. ${line}`} data-focus-sink className="w-full">
        <EmptyState page headingLevel={1} illustration={picture} title={title} description={line} className="min-h-0 px-0 py-0 sm:py-0" />
      </div>
      <div className="mt-5 flex w-full flex-col items-center justify-center gap-2 lg:flex-row lg:flex-wrap">{children}</div>
    </div>
  );
}
