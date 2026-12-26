import { swapPointLabel, type FarPoint, type Vertex } from '@festie/shared/utils';
import Button from '../ui/Button';

interface FarPointNoteProps {
  far: FarPoint | null | undefined;
  /** Sets the swapped pair. Left out for a zone, which offers no swap. */
  onSwap?: (coord: Vertex) => void;
  /** Id of the control that gets the focus after a swap: the coordinates field of the point, or the nearest one it has. */
  focusId?: string;
}

/** Warns that a map point lies far from the site. The point moves only when the person presses the button. */
export default function FarPointNote({ far, onSwap, focusId }: FarPointNoteProps) {
  if (!far) return null;
  const { swap } = far;
  // The swap removes the button, so the focus would fall to the page body.
  const swapAndFocus = (coord: Vertex) => {
    onSwap?.(coord);
    if (focusId) document.getElementById(focusId)?.focus();
  };
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-accent-amber">
      <span>{far.text}</span>
      {swap && onSwap && (
        <Button variant="secondary" size="sm" onClick={() => swapAndFocus(swap)}>
          {swapPointLabel(swap)}
        </Button>
      )}
    </div>
  );
}
