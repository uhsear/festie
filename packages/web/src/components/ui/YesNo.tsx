import type { ComponentProps } from 'react';
import Button from './Button';

/** One button of a last row. The row sets its kind, size and width. */
export interface Act extends Omit<ComponentProps<typeof Button>, 'children' | 'variant' | 'size' | 'fullWidth' | 'className'> {
  label: string;
}

/**
 * The last row of a question: Cancel left, the act right, equal halves. When a half gets too narrow they stack with
 * the act on top. In its own file, so the SOS question does not pull ActionRow into the first script.
 */
export function YesNo({ no, yes, danger = false }: { no: Act; yes: Act; danger?: boolean }) {
  const half = ({ label, ...act }: Act, variant: ComponentProps<typeof Button>['variant']) => (
    <Button type="button" size="lg" variant={variant} {...act} className="min-w-0 flex-[1_1_7.75rem] wrap-anywhere">
      {label}
    </Button>
  );
  return (
    <div className="flex flex-wrap-reverse gap-2">
      {half(no, 'quiet')}
      {half(yes, danger ? 'danger' : 'primary')}
    </div>
  );
}
