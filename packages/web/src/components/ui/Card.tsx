import { type CSSProperties, type HTMLAttributes, type ReactNode, type Ref } from 'react';
import { cn } from '@/lib/utils';

/* ---------------------------------------------------------------------------
 * Variant & padding maps
 * -------------------------------------------------------------------------*/

const variantStyles = {
  default: 'bg-bg-card border border-border-edge rounded-xl',
  // A hairline-ruled block on the page ground: no fill, no frame, no radius (Account).
  section: 'border-b border-border-light py-4 first:pt-0',
} as const;

const paddingStyles = {
  none: '',
  sm: 'p-3',
  md: 'p-4',
  lg: 'p-6',
} as const;

/* ---------------------------------------------------------------------------
 * Card root
 * -------------------------------------------------------------------------*/

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  variant?: keyof typeof variantStyles;
  padding?: keyof typeof paddingStyles;
  /** The card holds Rows: less space above and below, and the ground of a pressed or selected row reaches the edges. */
  rows?: boolean;
  ref?: Ref<HTMLDivElement>;
}

const ROWS = 'overflow-hidden px-4 py-1';

function CardRoot({ variant = 'default', padding = variant === 'section' ? 'none' : 'md', rows, className, style, ref, ...props }: CardProps) {
  return (
    <div
      ref={ref}
      className={cn(variantStyles[variant], rows ? ROWS : paddingStyles[padding], className)}
      style={rows ? ({ '--row-bleed': '1rem', ...style } as CSSProperties) : style}
      {...props}
    />
  );
}

/* ---------------------------------------------------------------------------
 * Compound sub-components
 * -------------------------------------------------------------------------*/

interface CardSectionProps extends HTMLAttributes<HTMLDivElement> {
  children?: ReactNode;
  ref?: Ref<HTMLDivElement>;
}

function Header({ className, ref, ...props }: CardSectionProps) {
  return (
    <div
      ref={ref}
      className={cn('flex items-center gap-3 mb-3 pb-3 border-b border-border-light', className)}
      {...props}
    />
  );
}

function Body({ className, ref, ...props }: CardSectionProps) {
  return <div ref={ref} className={cn('flex-1', className)} {...props} />;
}

/* ---------------------------------------------------------------------------
 * Compose & export
 * -------------------------------------------------------------------------*/

export const Card = Object.assign(CardRoot, {
  Header,
  Body,
});
