import type { InputHTMLAttributes, ReactNode } from 'react';
import { cn } from '../../lib/utils';

interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'children'> {
  label: ReactNode;
  description?: ReactNode;
  /** Right-aligned content inside the label, e.g. a stage name. */
  trailing?: ReactNode;
  /** Classes for the wrapping label (the 44px tap target). */
  className?: string;
}

/** Labelled checkbox: 24px native box (aqua accent via base.css), 44px target, aqua focus ring. */
export default function Checkbox({ label, description, trailing, className, disabled, ...inputProps }: CheckboxProps) {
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
        type="checkbox"
        disabled={disabled}
        className="mt-2.5 h-6 w-6 min-w-6 shrink-0 p-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua"
      />
      <span className="min-w-0 flex-1 self-center">
        {label}
        {description && <span className="block text-xs text-text-muted">{description}</span>}
      </span>
      {trailing && <span className="self-center">{trailing}</span>}
    </label>
  );
}
