import type { MouseEvent, ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { CHOSEN } from './choiceLook';

interface SideListItem<T extends string> {
  id: T;
  label: string;
  /** A quiet second line: what stands behind the item. */
  second?: string;
  icon?: ReactNode;
  /** Red words, for the place where an account ends. */
  danger?: boolean;
  /** Draws a link to a place on this page. Without it the item is a button that opens a view. */
  href?: string;
}

interface SideListProps<T extends string> {
  /** The accessible name of the navigation. */
  label: string;
  items: readonly SideListItem<T>[];
  current: T | null;
  onSelect: (id: T, event: MouseEvent<HTMLElement>) => void;
  /** Layout of the column: width, sticky, when it shows. */
  className?: string;
}

const ITEM =
  'flex w-full min-h-11 items-center gap-2 rounded px-3 py-2 text-left text-sm font-semibold no-underline cursor-pointer transition-colors duration-(--duration-med) focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-aqua [&_svg]:size-4 [&_svg]:shrink-0';

/** The list of sections beside a page from 1024px: More and Admin. The chosen one has the tint of a chosen chip. */
export default function SideList<T extends string>({ label, items, current, onSelect, className }: SideListProps<T>) {
  return (
    <nav aria-label={label} className={className}>
      <ul className="m-0 list-none space-y-1 p-0">
        {items.map(({ id, label: words, second, icon, danger, href }) => {
          const chosen = id === current;
          const look = cn(
            ITEM,
            chosen ? CHOSEN : cn('hover:bg-surface-hover', danger ? 'text-text-danger' : 'text-text-secondary hover:text-text-primary'),
          );
          const body = (
            <>
              {icon && (
                <span className="inline-flex" aria-hidden="true">
                  {icon}
                </span>
              )}
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {/* The space keeps the two lines apart in the spoken name. */}
                {second ? `${words} ` : words}
                {second && <span className="block font-normal">{second}</span>}
              </span>
            </>
          );
          return (
            <li key={id}>
              {href ? (
                <a href={href} aria-current={chosen ? 'location' : undefined} className={look} onClick={(e) => onSelect(id, e)}>
                  {body}
                </a>
              ) : (
                <button type="button" aria-current={chosen ? 'page' : undefined} className={look} onClick={(e) => onSelect(id, e)}>
                  {body}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
