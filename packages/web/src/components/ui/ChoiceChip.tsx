import type { ReactNode } from 'react';
import { Link, type LinkProps } from '@tanstack/react-router';
import { Check } from 'lucide-react';
import { useHaptics } from '@/hooks/useHaptics';
import { cn } from '@/lib/utils';
import { CHIP, CHIP_CHOSEN, CHIP_REST } from './choiceLook';

interface ChipLook {
  label: ReactNode;
  chosen: boolean;
  /** A stage colour, drawn as a short bar before the words. */
  rail?: string;
  /** Any other colour, drawn as a 16px patch before the words. */
  patch?: string;
  /** A 16px sign before the words. */
  sign?: ReactNode;
  /** A small second line. */
  second?: ReactNode;
  id?: string;
  title?: string;
  'aria-label'?: string;
  'data-testid'?: string;
  className?: string;
}

type ChoiceChipProps = ChipLook &
  (
    | {
        /** `one` is a radio: put it in `<RovingGroup itemRole="radio" role="radiogroup">`. `many` is a pressed button. */
        kind: 'one' | 'many';
        /** Gets the new state. A radio that is already chosen reports nothing, unless it is `clearable`. */
        onChange: (chosen: boolean) => void;
        /** A second tap on the chosen radio takes the answer back. */
        clearable?: boolean;
        disabled?: boolean;
      }
    | { kind: 'link'; to: LinkProps['to']; search?: LinkProps['search'] }
  );

/** One loose choice. Choices that share one track are a SegmentedTablist. */
export default function ChoiceChip(props: ChoiceChipProps) {
  const { kind, label, chosen, rail, patch, sign, second } = props;
  const { select } = useHaptics();
  const shared = {
    id: props.id,
    title: props.title,
    'aria-label': props['aria-label'],
    'data-testid': props['data-testid'],
    className: cn(CHIP, chosen ? CHIP_CHOSEN : CHIP_REST, props.className),
  };
  const body = (
    <>
      {kind === 'many' && chosen && <Check className="size-4 shrink-0" aria-hidden="true" />}
      {rail && <span className="h-4 w-1 shrink-0 rounded-full" style={{ backgroundColor: rail }} aria-hidden="true" />}
      {patch && <span className="size-4 shrink-0 rounded-full border border-border-edge" style={{ backgroundColor: patch }} aria-hidden="true" />}
      {sign && (
        <span className="inline-flex shrink-0 [&_svg]:size-4" aria-hidden="true">
          {sign}
        </span>
      )}
      {second ? (
        <span className="flex min-w-0 flex-col items-center leading-tight">
          <span>{label}</span>
          <span className="text-xs font-medium leading-tight">{second}</span>
        </span>
      ) : (
        <span className="min-w-0">{label}</span>
      )}
    </>
  );

  if (props.kind === 'link') {
    return (
      <Link {...shared} to={props.to} search={props.search} aria-current={chosen ? 'page' : undefined}>
        {body}
      </Link>
    );
  }

  const { onChange, clearable, disabled } = props;
  return (
    <button
      {...shared}
      type="button"
      disabled={disabled}
      {...(kind === 'one' ? { role: 'radio', 'aria-checked': chosen } : { 'aria-pressed': chosen })}
      onClick={() => {
        if (chosen && kind === 'one' && !clearable) return;
        select();
        onChange(!chosen);
      }}
    >
      {body}
    </button>
  );
}
