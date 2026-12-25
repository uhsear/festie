import React, { useState, useId } from 'react';
import { Eye, EyeOff, Search, X } from 'lucide-react';
import { cn } from '../../lib/utils';
import { inputBase } from '../../lib/styles';

// Both eye icons stay mounted and cross-fade (scale/opacity/blur) so the reveal toggle animates.
const EYE_ICON =
  'absolute inset-0 w-5 h-5 transition-[opacity,filter,scale] duration-(--duration-slow) ease-(--ease-standard) motion-reduce:transition-none';
const EYE_HIDDEN = 'opacity-0 scale-[0.25] blur-[4px] motion-reduce:scale-100 motion-reduce:blur-none';

// The round 44px button at the end of a field, 2px from its edge.
const END_BUTTON =
  'absolute right-0.5 top-1/2 -translate-y-1/2 text-text-secondary hover:text-text-primary transition-[color,scale] duration-(--duration-med) ease-(--ease-out) press-scale inline-flex items-center justify-center min-h-11 min-w-11 rounded-full';

// With an `end` button the frame carries the field look and the input is bare, so the button can have any width.
const FRAME =
  'flex items-center px-0 py-0 pr-px has-[input:focus-visible]:border-accent-aqua has-[input:focus-visible]:outline-2 has-[input:focus-visible]:-outline-offset-1 has-[input:focus-visible]:outline-accent-aqua has-[input:disabled]:border-transparent has-[input:disabled]:bg-bg-disabled';
const FRAMED_INPUT = 'min-h-11 min-w-0 flex-1 border-transparent bg-transparent focus-visible:border-transparent focus-visible:outline-none';
const FRAME_ERROR = 'border-accent-coral has-[input:focus-visible]:border-accent-coral has-[input:focus-visible]:outline-accent-coral';

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  helperText?: string;
  /** Keep the helper text under the error, for forms whose rules the user needs while fixing a mistake. */
  keepHelper?: boolean;
  isPassword?: boolean;
  variant?: 'default' | 'search';
  /** Shows an X at the end while there is text. Clear the value here; the field takes the focus back. */
  onClear?: () => void;
  /** A quiet Button inside the end of the field, for example Paste or Save. */
  end?: React.ReactNode;
}

export default function Input({
  label,
  error,
  helperText,
  keepHelper = false,
  isPassword = false,
  variant = 'default',
  onClear,
  end,
  className,
  type,
  id,
  'aria-describedby': ariaDescribedBy,
  ...props
}: InputProps) {
  const [showPassword, setShowPassword] = useState(false);
  const inputType = isPassword ? (showPassword ? 'text' : 'password') : type || 'text';
  const generatedId = useId();
  const inputId = id || generatedId;
  const labelOnly = label && !props['aria-label'];
  const errorId = error ? `${inputId}-error` : undefined;
  const helperId = helperText && (keepHelper || !error) ? `${inputId}-helper` : undefined;
  const describedBy = [errorId, helperId, ariaDescribedBy].filter(Boolean).join(' ') || undefined;

  const isSearch = variant === 'search';
  const canClear = onClear !== undefined && Boolean(props.value);

  return (
    <div className="w-full">
      {label && (
        <label htmlFor={inputId} className="block text-sm font-semibold text-text-primary mb-2">
          {label}
        </label>
      )}

      <div className={cn('relative', end && [inputBase, FRAME, error && FRAME_ERROR])}>
        {isSearch && (
          <Search
            className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-text-secondary pointer-events-none"
            aria-hidden="true"
          />
        )}

        <input
          id={inputId}
          type={inputType}
          aria-label={props['aria-label'] || (labelOnly ? undefined : props.placeholder || undefined)}
          aria-invalid={Boolean(error)}
          aria-describedby={describedBy}
          className={cn(
            inputBase,
            isSearch && 'pl-11.5',
            // Keep typed text clear of the 44px button at the end.
            (isPassword || onClear) && 'pr-12',
            error && 'border-accent-coral focus-visible:border-accent-coral focus-visible:outline-accent-coral',
            end && FRAMED_INPUT,
            className,
          )}
          {...props}
        />

        {canClear && (
          <button
            type="button"
            onClick={(event) => {
              onClear();
              event.currentTarget.parentElement?.querySelector('input')?.focus();
            }}
            className={END_BUTTON}
            aria-label="Clear search"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        )}

        {isPassword && (
          <button
            type="button"
            onClick={() => setShowPassword(!showPassword)}
            className={END_BUTTON}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
          >
            <span className="relative block w-5 h-5">
              <EyeOff className={cn(EYE_ICON, showPassword ? 'opacity-100' : EYE_HIDDEN)} aria-hidden="true" />
              <Eye className={cn(EYE_ICON, showPassword ? EYE_HIDDEN : 'opacity-100')} aria-hidden="true" />
            </span>
          </button>
        )}

        {end}
      </div>

      {error && (
        <p
          id={errorId}
          role="alert"
          className="flex items-start gap-1.5 wrap-anywhere text-sm text-[var(--color-text-danger)] mt-2 field-error-enter"
        >
          {/* 1lh puts the sign on the first line at every text size. */}
          <svg
            className="h-[1lh] w-4 shrink-0"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="10" />
            <path d="M12 8v4m0 4h.01" />
          </svg>
          {error}
        </p>
      )}

      {helperId && (
        <p id={helperId} className="text-sm text-text-secondary mt-2">
          {helperText}
        </p>
      )}
    </div>
  );
}
