import type { ComponentProps } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '../../lib/utils';

const SIGN_INK = { done: 'text-accent-aqua', wait: 'text-accent-amber', failed: 'text-text-danger' } as const;

interface AuthNoticeProps extends Omit<ComponentProps<'div'>, 'children'> {
  sign: LucideIcon;
  tone: keyof typeof SIGN_INK;
  text: string;
}

/** One sentence on a page before the app: a sign in the colour of the tone, then the words. Its spaces stay the same at large text, so the words keep the room. */
// shortcut: the same card as the Notice of the kit, use that one when it is on main.
export default function AuthNotice({ sign: Sign, tone, text, className, ...rest }: AuthNoticeProps) {
  return (
    <div
      {...rest}
      className={cn(
        'flex min-h-[60px] items-start gap-[12px] rounded border border-border-edge bg-bg-card px-[16px] py-[19px] text-sm leading-snug text-text-primary wrap-anywhere',
        className,
      )}
    >
      <Sign className={cn('size-[20px] shrink-0', SIGN_INK[tone])} aria-hidden="true" />
      <p className="min-w-0 flex-1 text-pretty">{text}</p>
    </div>
  );
}
