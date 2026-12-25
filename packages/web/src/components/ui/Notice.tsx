import type { ComponentProps, ReactNode } from 'react';
import { X, type LucideIcon } from 'lucide-react';
import { cn } from '../../lib/utils';
import IconButton from './IconButton';

export type NoticeTone = 'info' | 'done' | 'wait' | 'failed';

const SIGN_INK: Record<NoticeTone, string> = {
  info: 'text-accent-aqua',
  done: 'text-accent-aqua',
  wait: 'text-accent-amber',
  failed: 'text-text-danger',
};

/**
 * The card under a notice. A caller whose region must hold the words only puts a `flat` Notice on it.
 * The sign and the sides are in px: at 200 % text a small phone keeps its width for the words.
 */
export const NOTICE_GROUND = 'min-h-[60px] rounded border border-border-edge bg-bg-card py-[7px] pl-[16px] pr-[8px]';

/** Added to a notice that floats over the page: a toast, and the bar of a new version. */
export const NOTICE_FLOAT = 'border-border-input shadow-[0_8px_24px] shadow-black/45';

interface NoticeProps extends Omit<ComponentProps<'div'>, 'title' | 'children'> {
  /** A lucide icon. It alone takes the colour of the tone; the words and the ground never do. */
  sign?: LucideIcon;
  signClassName?: string;
  tone?: NoticeTone;
  title?: ReactNode;
  text?: ReactNode;
  /** One quiet pill. It drops under the words when they leave it no room. */
  action?: ReactNode;
  onClose?: () => void;
  closeProps?: Partial<ComponentProps<typeof IconButton>> & { 'data-testid'?: string };
  /** No ground, line, padding or corner: for a notice inside a card. */
  flat?: boolean;
}

/** One sentence about the app or the festival: a sign, words, at most one action and Close. */
export default function Notice({
  sign: Sign,
  signClassName,
  tone = 'info',
  title,
  text,
  action,
  onClose,
  closeProps,
  flat = false,
  className,
  ...rest
}: NoticeProps) {
  return (
    <div
      {...rest}
      className={cn(
        'flex items-start text-left text-sm text-text-primary',
        !flat && NOTICE_GROUND,
        onClose && 'relative',
        onClose && (flat ? 'pr-[48px]' : 'pr-[56px]'),
        className,
      )}
    >
      {Sign && <Sign className={cn('mr-[12px] mt-3 size-[20px] shrink-0', SIGN_INK[tone], signClassName)} aria-hidden="true" />}
      <div className="flex min-w-0 flex-1 flex-wrap items-start gap-x-3">
        {/* The words take the free room. Under 11rem the actions go to a row of their own. A caller with short words sets --words to auto. */}
        <div className="flex min-h-11 min-w-0 flex-[999_1_var(--words,11rem)] flex-col justify-center py-[3px] leading-snug text-pretty [overflow-wrap:anywhere]">
          {title != null && <div className="font-semibold">{title}</div>}
          {text != null && <div className="text-text-secondary">{text}</div>}
        </div>
        {(action || onClose) && (
          <div className="ml-auto flex grow flex-wrap items-center gap-2">
            {action}
            {onClose && (
              <IconButton
                label="Close"
                icon={<X className="h-5 w-5" aria-hidden="true" />}
                onClick={onClose}
                {...closeProps}
                className={cn('absolute min-h-[44px] min-w-[44px]', flat ? 'right-0 top-0' : 'right-[8px] top-[7px]')}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}
