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
  'flex min-h-14 min-w-min flex-1 items-center gap-[12px] py-2 text-left transition-colors duration-(--duration-fast)';
// The words keep 130 px times the text scale, or what a narrow window leaves beside a face and an arrow.
const WORDS_MIN = 'min-w-[min(8.125rem,calc(100vw-7.75rem))]';
const PRESS =
  'cursor-pointer hover:bg-bg-card-hover active:bg-[var(--color-overlay-4)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-aqua';
// Between two rows only, also when each row is the one child of a list item.
const HAIRLINE =
  'border-border [[data-row]+&,:has(>[data-row])+li>&]:border-t';

/** A sign on a quiet disc, for a row about a thing in place of a person. */
export function SignDisc({ children }: { children: ReactNode }) {
  return (
    <span
      aria-hidden="true"
      className="flex-center w-10 h-10 shrink-0 rounded-full bg-[var(--color-overlay-5)] text-text-primary [&_svg]:size-5"
    >
      {children}
    </span>
  );
}

function CheckBox({ on, onChange, disabled }: { on: boolean; onChange?: () => void; disabled: boolean }) {
  return (
    <span className="relative h-6 w-6 shrink-0">
      <input
        type="checkbox"
        checked={on}
        onChange={onChange}
        disabled={disabled}
        // The one corner of 8 in the kit: 12 on a box of 24 is a disc, which means radio.
        style={{ appearance: 'none', borderRadius: 'var(--radius-sm)' }}
        className={cn(
          'block h-6 w-6 min-w-6 cursor-pointer border p-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua',
          on ? 'border-accent-aqua bg-accent-aqua' : 'border-border-input bg-transparent',
        )}
      />
      {on && (
        <Check
          aria-hidden="true"
          strokeWidth={2.5}
          className="pointer-events-none absolute inset-0 w-6 h-6 p-1 text-[var(--text-on-light-accent)]"
        />
      )}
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
  // A Card with `rows` sets --row-bleed: the row reaches the edges of the card, its content keeps the side space.
  const side = waiting ? 12 : 'var(--row-bleed, 0px)';
  const target = {
    className: cn(TARGET, disabled ? 'pointer-events-none opacity-50' : (to || onPress) && PRESS),
    style: { paddingInline: side },
  };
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
        <span className={cn('flex-1', WORDS_MIN)}>
          <span
            className={cn(
              'block text-[length:var(--font-size-16)] font-semibold leading-[1.35] [overflow-wrap:anywhere]',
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
            'size-5 shrink-0 text-text-secondary transition-transform duration-(--duration-fast) ease-out',
            expanded && 'rotate-90',
          )}
        />
      )}
      {opens === 'web' && <ExternalLink aria-hidden="true" className="size-5 shrink-0 text-text-secondary" />}
    </>
  );

  return (
    <div
      // A dashed row has its own line, so the row after it draws no hairline.
      data-row={waiting ? undefined : ''}
      style={waiting ? undefined : { marginInline: 'calc(var(--row-bleed, 0px) * -1)' }}
      className={cn(
        'relative flex flex-wrap items-center',
        HAIRLINE,
        selected && 'bg-bg-chosen',
        waiting && 'my-1 overflow-hidden rounded border border-dashed border-text-secondary',
        sosSpace && 'max-lg:pr-[76px]',
        className,
      )}
    >
      {to ? (
        <Link
          {...({ to, params, search } as LinkProps)}
          {...target}
          aria-current={chosen || undefined}
          disabled={disabled}
        >
          {body}
        </Link>
      ) : select ? (
        <label {...target}>{body}</label>
      ) : onPress ? (
        <button
          type="button"
          onClick={onPress}
          {...target}
          disabled={disabled}
          aria-current={chosen || undefined}
          aria-expanded={expanded}
        >
          {body}
        </button>
      ) : (
        <div {...target} aria-current={chosen || undefined}>
          {body}
        </div>
      )}
      {action && (
        <div
          className="ml-auto flex min-w-0 max-w-full items-center py-1.5 pl-3"
          style={{ paddingRight: side }}
        >
          {action}
        </div>
      )}
    </div>
  );
}
