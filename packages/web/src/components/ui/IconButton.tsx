import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { cn } from '../../lib/utils';

interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  /** lucide-react icon (or any ReactNode). An svg is drawn at 20px. */
  icon: ReactNode;
  /** Required — maps to aria-label. Falls back to title for tooltip. */
  label: string;
  /** default: muted → primary on hover; danger: muted → coral on hover. */
  variant?: 'default' | 'danger';
  /** A button that turns something on and off. When on: chosen tint and ink. */
  on?: boolean;
  /** Over a map or a picture: larger, with a solid ground, line and shadow. */
  floating?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

/** Icon-only round button. The tap area is at least 44px and the label is required. */
function IconButton({
  icon,
  label,
  variant = 'default',
  on,
  floating,
  className,
  type = 'button',
  ref,
  ...rest
}: IconButtonProps) {
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={label}
      aria-pressed={on}
      className={cn(
        // The numbers of iconButton in @festie/shared/tokens. The grey pair of a disabled button comes from components.css.
        'inline-flex items-center justify-center min-h-11 min-w-11 rounded-full [&_svg]:size-5 transition-[color,background-color,border-color,scale] duration-(--duration-med) ease-(--ease-out) press-scale disabled:border-transparent',
        'focus-visible:outline-2 focus-visible:outline-accent-aqua',
        !on && [
          'text-text-muted hover:bg-[var(--color-overlay-5)]',
          variant === 'danger' ? 'hover:text-accent-coral' : 'hover:text-text-primary',
        ],
        // The ground of a floating Button. kit.test.ts keeps the two equal: an import would move Button out of the entry chunk.
        floating &&
          'min-h-12 min-w-12 border bg-bg-card border-border-edge text-text-primary hover:bg-bg-hover shadow-[0_2px_8px_var(--color-shade-7)]',
        on && 'bg-bg-chosen text-text-chosen',
        className,
      )}
      {...rest}
    >
      {icon}
    </button>
  );
}

export default IconButton;
