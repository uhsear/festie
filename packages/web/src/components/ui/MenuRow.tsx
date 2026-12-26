import { useId, type ComponentType, type ReactNode } from 'react';
import { ChevronRight, Loader } from 'lucide-react';
import { cn } from '../../lib/utils';

interface MenuRowProps {
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' }>;
  label: string;
  onClick?: () => void;
  /** Opens an outside page in a new tab. */
  href?: string;
  /** Shows the arrow of a row that opens another page. */
  opens?: boolean;
  /** The tap counted and its result is on the way. The row keeps the focus and takes no second tap. */
  busy?: boolean;
  /** A control at the end, such as a Switch. The row itself is then no button. It gets the id of the label, to name the control. */
  end?: (labelId: string) => ReactNode;
  'data-testid'?: string;
}

/** One row of a menu: sign, words and an arrow or a control, at least 56px high, with a hairline to the row above. */
export default function MenuRow({ icon: Icon, label, onClick, href, opens, busy, end, 'data-testid': testId }: MenuRowProps) {
  const labelId = useId();
  const className = cn(
    'relative -mx-3 flex min-h-14 items-center gap-3 rounded px-3 py-1.5 text-left text-base font-semibold text-text-primary no-underline',
    // Pixel spacing on a phone, so with a large browser font the room goes to the words.
    'max-md:[--spacing:4px]',
    'before:absolute before:inset-x-3 before:top-0 before:h-px before:bg-border first:before:hidden',
    !end && [
      'cursor-pointer transition-[background-color] duration-(--duration-fast) hover:bg-[var(--color-overlay-5)]',
      'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-aqua',
    ],
  );
  const body = (
    <>
      <Icon className="size-5 shrink-0 text-text-secondary" aria-hidden="true" />
      <span id={labelId} className="min-w-0 flex-1 wrap-break-word">
        {label}
      </span>
      {opens && <ChevronRight className="size-5 shrink-0 text-text-secondary" aria-hidden="true" />}
      {end?.(labelId)}
    </>
  );
  if (end) return <div className={className}>{body}</div>;
  if (href) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className={className} data-testid={testId}>
        {body}
      </a>
    );
  }
  return (
    <button type="button" onClick={busy ? undefined : onClick} aria-disabled={busy || undefined} aria-busy={busy || undefined} className={className} data-testid={testId}>
      {body}
      {busy && (
        <>
          <Loader className="size-5 shrink-0 animate-spin text-text-secondary" aria-hidden="true" />
          <span className="sr-only">, loading</span>
        </>
      )}
    </button>
  );
}
