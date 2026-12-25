import type { InputHTMLAttributes, ReactNode } from 'react';
import { cn } from '../../lib/utils';

interface RadioProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'children'> {
  label: ReactNode;
  description?: ReactNode;
  /** Classes for the wrapping label (the 44px tap target). */
  className?: string;
}

/** Labelled radio: 24px native control (aqua accent via base.css), 44px target, aqua focus ring. Mirrors Checkbox. */
export default function Radio({ label, description, className, disabled, ...inputProps }: RadioProps) {
  return (
    <label
      className={cn(
        'flex min-h-11 items-start gap-2 text-sm text-text-primary',
        disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer',
        className,
      )}
    >
      <input
        {...inputProps}
        type="radio"
        disabled={disabled}
        // The margin lines the control up with a first text line; a caller that centres its row needs none.
        className="mt-2.5 [.items-center>&]:mt-0 h-6 w-6 min-w-6 shrink-0 p-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua"
      />
      <span className="min-w-0 flex-1 self-center">
        {label}
        {description && <span className="block text-xs text-text-muted">{description}</span>}
      </span>
    </label>
  );
}
