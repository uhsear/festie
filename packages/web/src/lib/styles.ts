const field =
  'w-full px-4 py-2.5 bg-bg-card border border-border-input rounded text-base text-text-primary placeholder:text-text-placeholder transition-[border-color,box-shadow] duration-(--duration-med) focus:shadow-none focus-visible:border-accent-aqua focus-visible:outline-2 focus-visible:-outline-offset-1 focus-visible:outline-accent-aqua disabled:border-transparent disabled:bg-bg-disabled disabled:text-text-disabled aria-invalid:border-accent-coral aria-invalid:outline-accent-coral';

/** The field look of every input: 48px high, border-input (3:1), 12px corner, and one 2px aqua line over the border on focus. aria-invalid makes the line red. 16px text avoids the iOS focus zoom. */
export const inputBase = `min-h-12 ${field}`;

/** The same field, 44px high and with 14px text from 768px, for a dense editor. */
export const inputCompact = `min-h-11 md:text-sm ${field}`;

/** Add it to inputCompact for the cells of a set line. From 1024px a cell has no line and no ground until the pointer, the focus or a mistake is there. */
export const inputQuiet = 'lg:bg-transparent lg:not-hover:not-aria-invalid:border-transparent';

/** The card around an inline form or summary in the crew tools. */
export const inlineFormCard = 'p-3 rounded-xl bg-bg-card border border-border space-y-3';

/** The label above a section of a page (Activity, Polls, Meeting points). */
export const sectionHeading = 'text-sm font-semibold text-text-secondary';

/** The frame of a data table. Add tableNumber to the head and the cells of a column of numbers. */
export const tableHead = 'text-left text-xs font-semibold text-text-secondary';
export const tableCell = 'h-11 border-b border-border-edge text-sm';
export const tableNumber = 'text-right tabular-nums';
