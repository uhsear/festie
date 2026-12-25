import type { ComponentProps, ReactNode } from 'react';
import { AlertCircle, X } from 'lucide-react';
import Button from './Button';
import IconButton from './IconButton';
import { STICKY_BAR_CONTROLS, stickyBarRef } from '../../lib/stickyBar';
import { cn } from '../../lib/utils';

/** One button of a last row. The row sets its kind, size and width. */
export interface Act extends Omit<ComponentProps<typeof Button>, 'children' | 'variant' | 'size' | 'fullWidth' | 'className'> {
  label: string;
  /** Shown under 360px and at large text on a phone ("Save 2" for "Save 2 changes"). The full label is still spoken. */
  short?: string;
}

function ActButton({ act, variant, className }: { act: Act; variant: ComponentProps<typeof Button>['variant']; className: string }) {
  const { label, short, ...button } = act;
  return (
    <Button
      type="button"
      size="lg"
      variant={variant}
      // A busy button speaks its loadingLabel.
      aria-label={short && !button.isLoading ? label : undefined}
      {...button}
      className={cn('min-w-0 max-w-full wrap-anywhere', className)}
    >
      {short ? (
        <>
          {/* rem in a media query is the text size of the browser: 360px, and 504px at 140 %. */}
          <span className="max-[22.5rem]:hidden">{label}</span>
          <span className="hidden max-[22.5rem]:inline">{short}</span>
        </>
      ) : (
        label
      )}
    </Button>
  );
}

interface ActsProps {
  /** The one filled button. */
  main: Act;
  second?: Act;
  quiet?: Act;
  /** Keeps the place of the round SOS button free at the right, on a page that shows it there. */
  sosRoom?: boolean;
}

interface BarProps {
  /**
   * Docks the row at the foot of the page. `float` stands 8px above the tab bar with round corners and, from lg up, at
   * the edge over the full width. `edge` is for a page that covers the tab bar: at the edge at every width.
   */
  bar?: 'float' | 'edge';
  /** Name of the bar for a screen reader. */
  name?: string;
  /** Words at the left ("2 unsaved changes"). Below lg they are only spoken: put the count in the main button too. */
  note?: string;
  /** Why the last act failed, or what stops it. It stays until the caller takes it away. */
  failed?: { title: string; detail?: string };
  /** The bar of a selection: how many are chosen, and an X that clears them. */
  selected?: number;
  onClear?: () => void;
}

/**
 * The last row of an offer: main first, then second, then quiet. The main button is the widest and never leaves the
 * bottom line: what does not fit, and the second one in a low window, goes to a line above it.
 */
export default function ActionRow({ main, second, quiet, sosRoom, bar, ...words }: ActsProps & BarProps) {
  const row = (
    <div className={cn('flex flex-wrap-reverse items-center gap-2', sosRoom && 'max-lg:min-h-16 max-lg:pr-19', bar && 'lg:ml-auto')}>
      <ActButton act={main} variant="primary" className="flex-[4_1_auto]" />
      {second && <ActButton act={second} variant="secondary" className="flex-[1_1_auto] [@media(max-height:679px)]:basis-full" />}
      {quiet && <ActButton act={quiet} variant="ghost" className="flex-[1_1_auto]" />}
    </div>
  );
  return bar ? <Bar at={bar} {...words}>{row}</Bar> : row;
}

function Bar({ at, name = 'Actions', note, failed, selected, onClear, children }: Omit<BarProps, 'bar'> & { at: 'float' | 'edge'; children: ReactNode }) {
  return (
    <div
      ref={stickyBarRef}
      role="region"
      aria-label={name}
      className={cn(
        // The negative offsets cancel the padding of the page (AppShell), so nothing shows below the bar.
        // The rem width undocks it at very large text on a phone, where it would cover the page.
        'sticky z-10 flex flex-col gap-2 border-border-edge bg-bg-card max-[14rem]:static lg:flex-row lg:items-center lg:gap-4',
        'transition-[translate] duration-(--duration-spatial-med) ease-(--ease-out) starting:translate-y-full',
        at === 'float'
          ? '-bottom-2 -mx-2 rounded-xl border p-2 shadow-[0_4px_16px_var(--color-shade-8)] sm:-mx-4 lg:-bottom-4 lg:-mx-6 lg:rounded-none lg:border-x-0 lg:border-b-0 lg:px-6 lg:py-3 lg:shadow-none'
          : '-bottom-4 -mx-4 border-t px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:-mx-6 sm:px-6',
        STICKY_BAR_CONTROLS,
      )}
    >
      {selected !== undefined && (
        <div className="flex items-center justify-between gap-2 max-lg:pl-3">
          <p role="status" className="text-sm font-semibold tabular-nums text-text-primary">
            {selected.toLocaleString('en-US')} selected
          </p>
          <IconButton label="Clear selection" icon={<X className="h-5 w-5" />} onClick={onClear} />
        </div>
      )}
      {failed && (
        <div role="alert" className="flex min-w-0 items-start gap-2 text-sm max-lg:px-3 max-lg:pt-2">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-text-danger)]" aria-hidden="true" />
          <p className="min-w-0 break-words text-text-secondary">
            <span className="font-semibold text-[var(--color-text-danger)]">{failed.title}</span>
            {failed.detail && <span className="block">{failed.detail}</span>}
          </p>
        </div>
      )}
      {note && !failed && (
        <p role="status" className="min-w-0 break-words text-sm text-text-secondary max-lg:sr-only">
          {note}
        </p>
      )}
      {children}
    </div>
  );
}

/**
 * The last row of a question: Cancel left, the act right, equal halves. When a half gets too narrow they stack with
 * the act on top.
 */
export function YesNo({ no, yes, danger = false }: { no: Act; yes: Act; danger?: boolean }) {
  const half = 'min-w-[min(100%,7.75rem)] flex-[1_1_calc(50%-4px)]';
  return (
    <div className="flex flex-wrap-reverse gap-2">
      <ActButton act={no} variant="ghost" className={half} />
      <ActButton act={yes} variant={danger ? 'danger' : 'primary'} className={half} />
    </div>
  );
}
