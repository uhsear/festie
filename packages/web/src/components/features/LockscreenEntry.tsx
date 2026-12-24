import { useState } from 'react';
import { Smartphone } from 'lucide-react';
import { useFestivalStore } from '@festie/shared/stores';
import { COPY } from '@festie/shared/constants';
import Button from '../ui/Button';
import { createLazyMount } from '../../lib/lazyMount';

const lazyLockscreen = createLazyMount(() => import('./LockscreenDialog'));

/** The schedule's "Lock screen image" button. Its dialog loads on first touch, so the schedule does not carry it. */
export default function LockscreenEntry() {
  const hasFestival = useFestivalStore((s) => Boolean(s.currentFestival));
  const [open, setOpen] = useState(false);
  const LockscreenDialog = lazyLockscreen.useLazyMount(open, () => setOpen(false));
  if (!hasFestival) return null;
  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        type="button"
        onPointerDown={lazyLockscreen.prefetch}
        onFocus={lazyLockscreen.prefetch}
        onClick={() => setOpen(true)}
      >
        <Smartphone className="w-4 h-4" aria-hidden="true" />
        {COPY.grid.lockScreenImageA11y}
      </Button>
      {LockscreenDialog && <LockscreenDialog open={open} onOpenChange={setOpen} initialMode="full" />}
    </>
  );
}
