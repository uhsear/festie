import type { ReactNode } from 'react';
import { cn } from '../../lib/utils';

interface QuietFactProps {
  /** A decorative icon. An svg is drawn at 16px. */
  sign?: ReactNode;
  children: ReactNode;
  /** The value is an estimate: "about" stands in front. */
  about?: boolean;
  className?: string;
}

/** One quiet fact in a line: small sign, secondary ink, no ground. */
export default function QuietFact({ sign, children, about = false, className }: QuietFactProps) {
  return (
    <span
      className={cn(
        'inline-flex max-w-full items-start gap-2 text-[length:var(--font-size-14)] leading-[1.35] text-text-secondary',
        className,
      )}
    >
      {sign && (
        <span aria-hidden="true" className="flex h-[1.35em] shrink-0 items-center [&_svg]:size-4">
          {sign}
        </span>
      )}
      <span className="min-w-0 [overflow-wrap:anywhere]">
        {about && 'about '}
        {children}
      </span>
    </span>
  );
}
