/** The field look of every input: border-input (3:1), 12px radius, 44px height, outline focus. 16px text avoids the iOS focus zoom. */
export const inputBase =
  'w-full min-h-11 px-4 py-2.5 bg-bg-card border border-border-input rounded-lg text-base text-text-primary placeholder:text-text-placeholder transition-[border-color,box-shadow] duration-(--duration-med) focus-visible:border-accent-aqua focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua';

/** The card around an inline form or summary in the crew tools. */
export const inlineFormCard = 'p-3 rounded-xl bg-bg-card border border-border space-y-3';

/** The small caps label above a section of a page (Activity, Polls, Meeting points). */
export const sectionHeading = 'text-xs font-semibold uppercase tracking-wide text-text-muted';
