import type { InputHTMLAttributes, ReactNode } from 'react';
import { cn } from '../../lib/utils';

interface RadioProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'children'> {
  label: ReactNode;
  description?: ReactNode;
  /** Classes for the wrapping label (the 44px tap target). */
  className?: string;
}

/** Labelled radio for a form: 24px disc, 44px target, aqua focus ring. Mirrors Checkbox. */
export default function Radio({ label, description, className, disabled, ...inputProps }: RadioProps) {
  return (
    <label
      className={cn(
        'flex min-h-11 items-start gap-3 text-base text-text-primary',
        disabled ? 'cursor-not-allowed text-text-disabled' : 'cursor-pointer',
        className,
      )}
    >
      <input
        {...inputProps}
        type="radio"
        disabled={disabled}
        // When on, the border is 7px wide, so the ground shows as a dot of 10px.
        // The margin lines the control up with a first text line; a caller that centres its row needs none.
        className="mt-2.5 [.items-center>&]:mt-0 h-6 w-6 min-w-6 shrink-0 p-0 rounded-full appearance-none! forced-colors:appearance-auto! border border-border-input bg-transparent checked:border-[7px] checked:border-accent-aqua checked:bg-[var(--text-on-light-accent)] disabled:border-transparent disabled:bg-bg-disabled disabled:checked:border-border-input disabled:checked:bg-text-disabled transition-[border-color] duration-(--duration-med) focus:shadow-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua"
      />
      <span className="min-w-0 flex-1 self-center py-[max(0px,calc(1.375rem-0.5lh))] [.items-center>&]:py-0">
        {label}
        {description && <span className="block text-sm text-text-secondary">{description}</span>}
      </span>
    </label>
  );
}
