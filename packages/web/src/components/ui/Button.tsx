import React from 'react';
import { Check, Loader } from 'lucide-react';
import type { ButtonVariant } from '@festie/shared/tokens';
import { cn } from '../../lib/utils';

interface ButtonLook {
  /** `ghost` and `utility` are old names and draw quiet. */
  variant?: ButtonVariant;
  /** Red words on a quiet button, for an act that asks first. */
  tone?: 'danger';
  /** `sm` is an old name and draws md. */
  size?: 'sm' | 'md' | 'lg';
  /** A button that turns something on and off. When on: chosen tint and a check in place of the icon. */
  on?: boolean;
  /** A quiet button over a map or a picture: solid ground, line and shadow. */
  floating?: boolean;
  fullWidth?: boolean;
  className?: string;
}

interface ButtonProps extends ButtonLook, React.ButtonHTMLAttributes<HTMLButtonElement> {
  isLoading?: boolean;
  /** Label shown while loading, so the accessible name changes (aria-busy alone is rarely announced). Without one, the label stays and a screen-reader-only "loading" is added. */
  loadingLabel?: string;
  icon?: React.ReactNode;
  ref?: React.Ref<HTMLButtonElement>;
}

/** Ground of a button over a map or a picture. IconButton has the same classes. */
const floatingGround =
  'bg-bg-card border-border-edge text-text-primary hover:bg-bg-hover shadow-[0_2px_8px_var(--color-shade-7)]';

const quiet = 'bg-[var(--color-overlay-5)] text-text-primary hover:bg-text-primary/16';

const variantStyles: Record<ButtonVariant, string> = {
  primary:
    'bg-accent-aqua text-[var(--text-on-light-accent)] font-bold hover:bg-[var(--color-accent-aqua-hover)]',
  // The words are primary ink: secondary ink reads as disabled.
  secondary: 'text-text-primary border-accent-aqua/70 hover:border-accent-aqua',
  quiet,
  // SOS and the confirm of a destructive act only. White words need the deepened coral to pass WCAG AA.
  danger:
    'bg-accent-coral-strong text-text-on-accent font-bold hover:bg-[var(--color-accent-coral-strong-hover)] focus-visible:outline-text-primary',
  ghost: quiet,
  utility: quiet,
};

/** Class list for Button. Use it on a `Link` that must look like a button, so the two never drift. */
export function buttonClasses({
  variant = 'primary',
  tone,
  size,
  on,
  floating,
  fullWidth,
  hasIcon,
  className,
}: ButtonLook & { hasIcon?: boolean } = {}) {
  return cn(
    // The focus ring and the grey pair of a disabled button come from components.css.
    'inline-flex items-center justify-center gap-2 min-w-11 rounded-full border border-transparent font-semibold transition-[color,background-color,border-color,scale] duration-(--duration-med) ease-(--ease-out) press-scale disabled:border-transparent aria-busy:cursor-progress',
    on ? 'bg-bg-chosen text-text-chosen' : [variantStyles[variant], tone && 'text-text-danger', floating && floatingGround],
    // The numbers of buttonSize in @festie/shared/tokens. An icon side takes 2px less padding than the text side.
    size === 'lg'
      ? ['min-h-[3.25rem] px-4.5 py-2 text-[length:min(1rem,20.8px)] [&_svg]:size-5', hasIcon && 'px-5 pl-4.5']
      : // On a narrow phone the side padding does not grow with the text, so a long word keeps its room.
        [
          'min-h-11 px-4 max-[360px]:px-[min(0.75rem,12px)] py-1.5 text-sm [&_svg]:size-4',
          hasIcon && 'pl-3.5 max-[360px]:pl-[min(0.625rem,10px)]',
        ],
    fullWidth && 'w-full',
    className,
  );
}

export default function Button({
  variant,
  tone,
  size,
  on,
  floating,
  fullWidth,
  isLoading = false,
  loadingLabel,
  disabled = false,
  icon,
  className,
  children,
  onClick,
  ...props
}: ButtonProps) {
  // A busy button stays focusable (aria-disabled, not native disabled) so keyboard
  // focus is not dropped mid-request; activation is blocked here instead.
  const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (isLoading) {
      event.preventDefault();
      return;
    }
    onClick?.(event);
  };
  const sign = isLoading ? <Loader className="animate-spin" aria-hidden="true" /> : on ? <Check aria-hidden="true" /> : icon;

  return (
    <button
      aria-pressed={on}
      aria-disabled={isLoading || undefined}
      {...props}
      onClick={handleClick}
      disabled={disabled}
      aria-busy={isLoading || undefined}
      className={buttonClasses({ variant, tone, size, on, floating, fullWidth, hasIcon: !!sign, className })}
    >
      {sign}
      {isLoading && loadingLabel ? loadingLabel : children}
      {isLoading && !loadingLabel && <span className="sr-only">, loading</span>}
    </button>
  );
}
