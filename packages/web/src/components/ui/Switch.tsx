import { useState } from 'react';
import { cn } from '../../lib/utils';

interface SwitchProps {
  checked: boolean;
  /** Return the save's promise and the knob moves at once, then follows `checked` when the promise settles. */
  onChange: (next: boolean) => void | Promise<unknown>;
  label?: string;
  labelledBy?: string;
  describedBy?: string;
  disabled?: boolean;
  'data-testid'?: string;
}

export default function Switch({
  checked,
  onChange,
  label,
  labelledBy,
  describedBy,
  disabled,
  'data-testid': testId,
}: SwitchProps) {
  const [pending, setPending] = useState<boolean | null>(null);
  const shown = pending ?? checked;

  const toggle = () => {
    if (pending !== null) return;
    const result = onChange(!checked);
    if (!(result instanceof Promise)) return;
    setPending(!checked);
    // A tick late: React Query hands `checked` its new value from a timer it set before the save resolved.
    const settle = () => setTimeout(() => setPending(null));
    result.then(settle, settle);
  };

  return (
    <span className="inline-flex items-center justify-center min-h-11 min-w-11 shrink-0">
      <button
        type="button"
        role="switch"
        aria-checked={shown}
        aria-busy={pending !== null || undefined}
        aria-label={label}
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        disabled={disabled}
        aria-disabled={disabled || undefined}
        data-testid={testId}
        onClick={toggle}
        className={cn(
          'relative w-11 h-6 shrink-0 rounded-full after:absolute after:-inset-y-2.5 after:inset-x-0 after:content-[""] transition-colors duration-(--duration-med) ease-(--ease-out) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua',
          // eslint-disable-next-line no-restricted-syntax -- the switch track, not a CTA
          shown ? 'bg-accent-aqua' : 'bg-control-track-off',
        )}
      >
        <span
          className={cn(
            'absolute top-0.5 left-0.5 w-5 h-5 rounded-full transition-transform duration-(--duration-med) ease-(--ease-out)',
            // The track of a disabled switch is the disabled ground, where a white knob would vanish in the light theme.
            disabled ? 'bg-text-disabled' : 'bg-white',
            shown && 'translate-x-5',
          )}
        />
      </button>
    </span>
  );
}
