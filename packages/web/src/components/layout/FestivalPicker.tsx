import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useFestivalStore } from '@festie/shared/stores';
import Skeleton from '../ui/Skeleton';
import { useToast } from '../../lib/toastContext';
import { cn } from '../../lib/utils';
import { createLazyMount } from '../../lib/lazyMount';
import { usePageBackCloses } from '../../hooks/usePageBackCloses';

// The list dialog is its own chunk: a closed picker is only a pill, so the dialog, its rows and the follow prompt stay off first paint.
const lazyPickerDialog = createLazyMount(() => import('./FestivalPickerDialog'));

/**
 * Festival switcher: a pill trigger that opens a dialog grouped Live now /
 * Upcoming / Dates to come / Past, with dates and place (FestivalPickerDialog). Replaces the native select, which showed
 * only names and read "Select Festival" until the list loaded.
 */
export default function FestivalPicker() {
  const currentFestival = useFestivalStore((s) => s.currentFestival);
  const selectFestival = useFestivalStore((s) => s.selectFestival);
  const isLoading = useFestivalStore((s) => s.isLoading);
  const { toastError } = useToast();
  const [open, setOpen] = useState(false);
  const [switching, setSwitching] = useState(false);
  const PickerDialog = lazyPickerDialog.useLazyMount(open, () => setOpen(false));
  usePageBackCloses(() => setOpen(false));

  const handleChoose = async (id: string) => {
    // The dialog closes at once, so the trigger carries the busy state until the new festival is in.
    setSwitching(true);
    try {
      await selectFestival(id);
    } catch (err) {
      toastError(err, "Couldn't switch festival. Try again.");
    } finally {
      setSwitching(false);
    }
  };

  const name = currentFestival?.name;
  return (
    <>
      <button
        type="button"
        data-testid="festival-select"
        data-festival-id={currentFestival?.id ?? ''}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={name ? `Festival: ${name}. Change festival` : 'Choose a festival'}
        aria-busy={switching || undefined}
        onPointerDown={lazyPickerDialog.prefetch}
        onFocus={lazyPickerDialog.prefetch}
        onClick={() => setOpen(true)}
        className={cn(
          'festival-select inline-flex items-center gap-2',
          'min-h-[44px] py-2 pl-3.5 pr-3 bg-bg-card border border-border rounded-full',
          'text-text-primary text-sm font-semibold cursor-pointer',
          // Below sm: the window less the two gutters, the widest status pill, two gaps and the empty status box.
          'max-w-[min(220px,calc(100vw-170px))] sm:max-w-[min(340px,40vw)]',
          'backdrop-blur-[8px] transition-[scale] duration-(--duration-med) ease-(--ease-out) press-scale',
          'focus-visible:outline-2 focus-visible:outline-accent-aqua focus-visible:outline-offset-2',
        )}
      >
        {switching ? (
          <span className="truncate">Switching…</span>
        ) : name ? (
          <span className="truncate">{name}</span>
        ) : isLoading ? (
          <span className="inline-flex" aria-hidden="true">
            <Skeleton className="h-5 w-32 rounded" />
          </span>
        ) : (
          <span className="truncate">Choose a festival</span>
        )}
        <ChevronDown className="w-4 h-4 shrink-0" aria-hidden="true" />
      </button>

      {PickerDialog && <PickerDialog open={open} onOpenChange={setOpen} onChoose={(id) => void handleChoose(id)} />}
    </>
  );
}
