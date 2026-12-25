import type { ReactNode } from 'react';
import { Check, CircleAlert } from 'lucide-react';
import type { StatusWordKind } from '@festie/shared/utils/facts';
import { cn } from '../../lib/utils';

const INK: Record<StatusWordKind, string> = {
  live: 'text-live-text',
  soon: 'text-accent-amber',
  later: 'text-text-primary',
  over: 'font-medium text-text-secondary',
  waiting: 'text-text-primary',
  draft: 'text-text-primary',
  done: 'text-text-primary',
  failed: 'text-text-danger',
};

/** The shape says the state too, so the colour is never alone. Nothing here moves. */
function signOf(kind: StatusWordKind): ReactNode {
  switch (kind) {
    case 'live':
      return <span className="w-2 h-2 rounded-full bg-live-fill" />;
    case 'waiting':
      return <span className="w-2 h-2 rounded-full border-2 border-accent-amber" />;
    case 'draft':
      return <span className="w-4 h-4 rounded-full border-2 border-dashed border-text-secondary" />;
    case 'done':
      return <Check className="w-4 h-4 text-accent-aqua" />;
    case 'failed':
      return <CircleAlert className="w-4 h-4" />;
    default:
      return null;
  }
}

interface StatusWordProps {
  kind: StatusWordKind;
  children: ReactNode;
  className?: string;
}

/** The state of a set, a row or a draft in one word or line: no ground and no line. */
export default function StatusWord({ kind, children, className }: StatusWordProps) {
  const sign = signOf(kind);
  return (
    <span
      className={cn(
        'inline-flex max-w-full items-start gap-1.5 text-[length:var(--font-size-14)] font-semibold leading-[1.35]',
        INK[kind],
        className,
      )}
    >
      {sign && (
        <span aria-hidden="true" className="flex h-[1.35em] shrink-0 items-center">
          {sign}
        </span>
      )}
      <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
    </span>
  );
}
