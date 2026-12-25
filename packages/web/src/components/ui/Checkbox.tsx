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

/** Labelled checkbox: 24px box with a check, 44px target, aqua focus ring. Radio has the same form. */
export default function Checkbox({ label, description, trailing, className, disabled, ...inputProps }: CheckboxProps) {
  return (
    <label
      className={cn(
        'flex min-h-11 items-start gap-3 text-base text-text-primary',
        disabled ? 'cursor-not-allowed text-text-disabled' : 'cursor-pointer',
        className,
      )}
    >
      <span className="relative mt-2.5 h-6 w-6 shrink-0">
        <input
          {...inputProps}
          type="checkbox"
          disabled={disabled}
          // The one corner of 8 in the kit: 12 on a box of 24 is a disc, which means radio.
          style={{ borderRadius: 'var(--radius-sm)' }}
          // base.css asks for the native box, so appearance needs the !. In forced colours the native box comes back.
          className="peer block h-6 w-6 min-w-6 p-0 appearance-none! forced-colors:appearance-auto! border border-border-input bg-transparent checked:border-accent-aqua checked:bg-accent-aqua aria-invalid:border-accent-coral disabled:border-transparent disabled:bg-bg-disabled transition-colors duration-(--duration-med) focus:shadow-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua"
        />
        <svg
          className="pointer-events-none absolute inset-1 h-4 w-4 text-[var(--text-on-light-accent)] opacity-0 peer-checked:opacity-100 peer-disabled:text-text-disabled forced-colors:hidden"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M20 6 9 17l-5-5" />
        </svg>
      </span>
      {/* The padding puts the first line on the middle of the box at every text size, and more lines go below it. */}
      <span className="min-w-0 flex-1 self-center py-[max(0px,calc(1.375rem-0.5lh))]">
        {label}
        {description && <span className="block text-sm text-text-secondary">{description}</span>}
      </span>
      {trailing && <span className="self-center">{trailing}</span>}
    </label>
  );
}
