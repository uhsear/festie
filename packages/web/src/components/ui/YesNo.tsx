import type { ComponentProps } from 'react';
import Button from './Button';
import { cn } from '../../lib/utils';

/** One button of a last row. The row sets its kind, size and width. */
export interface Act extends Omit<ComponentProps<typeof Button>, 'children' | 'variant' | 'size' | 'fullWidth' | 'className'> {
  label: string;
  /** Shown under 360px and at large text on a phone ("Save 2" for "Save 2 changes"). The full label is still spoken. */
  short?: string;
}

export function ActButton({ act, variant, className }: { act: Act; variant: ComponentProps<typeof Button>['variant']; className: string }) {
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

/**
 * The last row of a question: Cancel left, the act right, equal halves. When a half gets too narrow they stack with
 * the act on top. In its own file, so the SOS question does not pull ActionRow into the first script.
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
