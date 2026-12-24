export const INPUT_CLASS =
  'w-full min-w-0 px-3 py-2 min-h-11 rounded-xl bg-bg-primary border border-border-input text-text-primary placeholder:text-text-muted text-base md:text-sm';

// The next two carry no width: each caller adds w-full or flex-1.
export const COMPACT_INPUT_CLASS = 'px-3 py-2 min-h-11 rounded-xl bg-bg-primary border border-border-input text-base md:text-sm text-text-primary placeholder-text-muted focus:outline-none focus:ring-2 focus:ring-accent-aqua';
export const SEARCH_INPUT_CLASS = 'px-4 py-2 min-h-11 rounded-xl bg-bg-card border border-border-input text-text-primary placeholder-text-muted focus:outline-none focus:ring-2 focus:ring-accent-aqua';

// Surface only: each caller adds its own padding, and backdrop-blur-xl where it blurs.
export const PANEL_CLASS = 'bg-bg-card/60 border border-glass-border rounded-xl';

export const smallButton =
  'inline-flex items-center justify-center min-h-11 px-3 rounded-xl border border-glass-border text-sm text-text-primary hover:bg-bg-card transition-colors disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua';
