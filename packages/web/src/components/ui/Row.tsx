import type { ReactNode } from 'react';
import { Link, type LinkProps } from '@tanstack/react-router';
import { Check, ChevronRight, ExternalLink } from 'lucide-react';
import { PENDING_ROW_LABEL } from '@festie/shared/utils';
import { cn } from '../../lib/utils';
import { StageRail } from './StageName';
import StatusWord from './StatusWord';

interface RowProps extends Pick<LinkProps, 'to' | 'params' | 'search'> {
  /** What stands first: a StageRail, a face, a SignDisc or a sign of 20. */
  lead?: ReactNode;
  name: ReactNode;
  /** The second line: words or facts. */
  second?: ReactNode;
  /** A fact at the end of the row, part of the tap area. */
  end?: ReactNode;
  /** A second target: a button beside the words. It drops under them, at the right, when they get too narrow. */
  action?: ReactNode;
  /** `to` opens a page; `onPress` does something else. Without both the row is plain. */
  onPress?: () => void;
  /** The arrow for an `onPress` that opens a page, or the sign of a link that leaves the app. */
  opens?: 'page' | 'web';
  tone?: 'danger';
  /** The current one of a list: a check at the end. */
  chosen?: boolean;
  /** Select form: a check box first and a tint over the whole row. */
  selected?: boolean;
  /** The row opens its details below itself: the arrow turns down. */
  expanded?: boolean;
  /** Not sent yet: a dashed line and the words. */
  waiting?: boolean;
  /** This person needs help: a red rail. Say it in `second` too. */
  help?: boolean;
  /** On a phone page with the SOS button, nothing stands under it. */
  sosSpace?: boolean;
  disabled?: boolean;
  className?: string;
}

const TARGET =
  'flex min-h-14 min-w-min flex-[1_1_0] items-center gap-[12px] px-[var(--row-bleed,0px)] py-2 text-left transition-[background-color] duration-(--duration-fast)';
// The words keep 130 px times the text scale, or what a narrow window leaves beside a face and an arrow.
const WORDS_MIN = 'min-w-[min(8.125rem,calc(100vw-7.75rem))]';
const PRESS =
  'cursor-pointer hover:bg-[var(--color-overlay-2)] active:bg-[var(--color-overlay-4)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-aqua disabled:cursor-default disabled:opacity-50 disabled:hover:bg-transparent aria-disabled:pointer-events-none aria-disabled:opacity-50';
// Between two rows only, also when each row is the one child of a list item. A dashed row has its own line.
const HAIRLINE =
  "before:pointer-events-none before:absolute before:inset-x-[var(--row-bleed,0px)] before:top-0 before:border-border [[data-row]:not([data-waiting])+&]:before:border-t [li:not(:has(>[data-waiting]))+li>&]:before:border-t";

/** A sign on a quiet disc, for a row about a thing in place of a person. */
export function SignDisc({ children }: { children: ReactNode }) {
  return (
    <span
      aria-hidden="true"
      className="flex-center size-10 shrink-0 rounded-full bg-[var(--color-overlay-5)] text-text-primary [&_svg]:size-5"
    >
      {children}
    </span>
  );
}

function CheckBox({ on, onChange, disabled }: { on: boolean; onChange?: () => void; disabled: boolean }) {
  return (
    <span className="relative size-6 shrink-0">
      <input
        type="checkbox"
        checked={on}
        onChange={onChange}
        disabled={disabled}
        // The one corner of 8 in the kit: 12 on a box of 24 is a disc, which means radio.
        style={{ borderRadius: 'var(--radius-sm)' }}
        // base.css asks for the native box, so appearance needs the !. In forced colours the native box comes back.
        className="peer block size-6 min-w-6 cursor-[inherit] border border-border-input bg-transparent p-0 appearance-none! checked:border-accent-aqua checked:bg-accent-aqua focus:shadow-none focus-visible:outline-none forced-colors:appearance-auto!"
      />
      <Check
        aria-hidden="true"
        strokeWidth={2.5}
        className="pointer-events-none absolute inset-1 size-4 text-[var(--text-on-light-accent)] opacity-0 peer-checked:opacity-100 forced-colors:hidden"
      />
    </span>
  );
}

/** One line of a list: what it is, one or two facts, and at most one more target. */
export default function Row({
  lead,
  name,
  second,
  end,
  action,
  to,
  params,
  search,
  onPress,
  opens = to ? 'page' : undefined,
  tone,
  chosen = false,
  selected,
  expanded,
  waiting = false,
  help = false,
  sosSpace = false,
  disabled = false,
  className,
}: RowProps) {
  const danger = tone === 'danger';
  const select = selected !== undefined;
  const target = cn(TARGET, (to || onPress) && PRESS, waiting && 'px-3');
  const body = (
    <>
      {help && <StageRail color="var(--color-accent-coral-strong)" />}
      {select && <CheckBox on={selected} onChange={onPress} disabled={disabled} />}
      {lead && (
        <span className={cn('inline-flex shrink-0 items-center self-stretch', danger ? 'text-text-danger' : 'text-text-secondary')}>
          {lead}
        </span>
      )}
      {/* The end drops under the words when they get too narrow. */}
      <span className={cn('flex flex-1 flex-wrap items-center gap-x-3 gap-y-0.5', WORDS_MIN)}>
        <span className={cn('flex-[1_1_0]', WORDS_MIN)}>
          <span
            className={cn(
              'block text-[length:var(--font-size-16)] font-semibold leading-[1.3] [overflow-wrap:anywhere]',
              danger ? 'text-text-danger' : 'text-text-primary',
            )}
          >
            {name}
          </span>
          {second && (
            <span className="mt-0.5 block text-[length:var(--font-size-14)] leading-[1.35] text-text-secondary [overflow-wrap:anywhere]">
              {second}
            </span>
          )}
          {waiting && (
            <StatusWord kind="waiting" className="mt-0.5 flex">
              {PENDING_ROW_LABEL}
            </StatusWord>
          )}
        </span>
        {end && (
          <span className="inline-flex min-w-0 max-w-full items-center text-[length:var(--font-size-14)] leading-[1.35] text-text-secondary [overflow-wrap:anywhere]">
            {end}
          </span>
        )}
      </span>
      {chosen && <Check aria-hidden="true" className="size-5 shrink-0 text-accent-aqua" />}
      {(opens === 'page' || expanded !== undefined) && (
        <ChevronRight
          aria-hidden="true"
          className={cn(
            'size-5 shrink-0 text-text-secondary transition-[rotate] duration-(--duration-fast) ease-out',
            expanded && 'rotate-90',
          )}
        />
      )}
      {opens === 'web' && <ExternalLink aria-hidden="true" className="size-5 shrink-0 text-text-secondary" />}
    </>
  );

  return (
    <div
      data-row=""
      data-waiting={waiting ? '' : undefined}
      className={cn(
        'relative mx-[calc(var(--row-bleed,0px)*-1)] flex flex-wrap items-center transition-[background-color] duration-(--duration-fast)',
        HAIRLINE,
        selected && 'bg-bg-chosen',
        waiting && 'mx-0 my-1 overflow-clip rounded border border-dashed border-text-secondary',
        sosSpace && 'max-lg:pr-[76px]',
        className,
      )}
    >
      {to ? (
        <Link
          {...({ to, params, search } as LinkProps)}
          className={target}
          aria-current={chosen || undefined}
          disabled={disabled}
        >
          {body}
        </Link>
      ) : select ? (
        <label
          className={cn(
            target,
            'has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-accent-aqua',
            disabled && 'pointer-events-none opacity-50',
          )}
        >
          {body}
        </label>
      ) : onPress ? (
        <button
          type="button"
          onClick={onPress}
          className={target}
          disabled={disabled}
          aria-current={chosen || undefined}
          aria-expanded={expanded}
        >
          {body}
        </button>
      ) : (
        <div className={target} aria-current={chosen || undefined}>
          {body}
        </div>
      )}
      {action && (
        <div className={cn('ml-auto flex min-w-0 max-w-full items-center py-1.5 pl-3 pr-[var(--row-bleed,0px)]', waiting && 'pr-3')}>{action}</div>
      )}
    </div>
  );
}
