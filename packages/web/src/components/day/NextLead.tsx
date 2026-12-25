import type { ReactNode } from 'react';
import { ArrowUp, ChevronRight, Footprints } from 'lucide-react';
import { DAY_COPY } from '@festie/shared/constants/dayCopy';
import { GUIDE_BUTTON } from '@festie/shared/constants/guideCopy';
import type { LeadWords } from '@festie/shared/utils/dayRows';
import { resolveStageColor } from '@festie/shared/utils/stageColor';
import { cn } from '../../lib/utils';
import { RowOpenButton } from '../features/ArtistName';
import Button from '../ui/Button';

export interface NextLeadProps extends LeadWords {
  /** list: over the lineup, the whole block opens Now & Next. page: on Now & Next, with the way to the stage. */
  size: 'list' | 'page';
  /** The label and the big answer of nextLead(). */
  label: string;
  big: string;
  name: string;
  stageName?: string | null;
  stageColor?: string | null;
  /** list: Now & Next. page: the set. */
  onOpen: () => void;
  /** "2 min walk". Only on the page, like all that follows. */
  walk?: string | null;
  /** A FaceStack of the crew members who go. */
  faces?: ReactNode;
  /** "jordan, sam and 3 more go". */
  crewLine?: string | null;
  /** Without it there is no way to show: the stage has no place on the map. */
  onGuide?: () => void;
}

function Stage({ name, color }: { name: string; color?: string | null }) {
  return (
    <span className="inline-flex min-w-0 items-start gap-2 text-sm leading-[1.3] text-text-primary [overflow-wrap:anywhere]">
      <span
        aria-hidden="true"
        className="mt-[0.15em] h-[1em] w-1 shrink-0 rounded-full"
        style={{ backgroundColor: resolveStageColor(color, 'var(--color-text-muted)') }}
      />
      {name}
    </span>
  );
}

/** The first thing on the lineup and on Now & Next: which set, and how long until it starts. It stands on the page, without a box. */
export default function NextLead({ size, label, big, name, stageName, stageColor, spoken, leaveNow, timing, onOpen, walk, faces, crewLine, onGuide }: NextLeadProps) {
  const page = size === 'page';
  const leave = leaveNow && (
    <p aria-hidden="true" className="flex basis-full items-center gap-2 text-base font-semibold leading-[1.35] text-accent-amber">
      <Footprints className="size-5 shrink-0" />
      {DAY_COPY.leaveNow}
    </p>
  );
  // It stays mounted, so a screen reader says the words once, in the minute they appear.
  const leaveSpoken = (
    <span role="status" className="sr-only">
      {leaveNow ? DAY_COPY.leaveNow : ''}
    </span>
  );

  if (!page) {
    return (
      <div className="relative pt-3">
        <RowOpenButton label={spoken} onClick={onOpen} />
        <div aria-hidden="true" className="pointer-events-none grid gap-0.5 pr-9">
          <p className="text-sm leading-[1.35] text-text-secondary">{label}</p>
          <p className="type-display-sm line-clamp-2 text-text-primary [overflow-wrap:anywhere]">{name}</p>
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
            <p className="type-display-lg tabular-nums text-text-primary">{big}</p>
            {leave}
            {stageName && <Stage name={stageName} color={stageColor} />}
          </div>
          <ChevronRight className="absolute right-1 top-1/2 size-6 -translate-y-1/2 text-text-secondary" />
        </div>
        {leaveSpoken}
      </div>
    );
  }

  return (
    <section aria-label={label} className="grid max-w-[30rem] gap-1.5 pt-5 max-[359px]:gap-1 max-[359px]:pt-3">
      <p className="text-sm leading-[1.35] text-text-secondary">{label}</p>
      <h2 aria-label={name} className="type-heading relative -my-2.5 py-2.5 text-text-primary [overflow-wrap:anywhere]">
        <RowOpenButton label={name} onClick={onOpen} />
        <span aria-hidden="true" className="pointer-events-none line-clamp-3">
          {name}
        </span>
      </h2>
      <p className={cn('type-display-xl tabular-nums text-text-primary', 'max-[359px]:text-[length:2.5rem]')}>{big}</p>
      {leave}
      {leaveSpoken}
      {stageName && (
        <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <Stage name={stageName} color={stageColor} />
          {walk && <span className="text-sm leading-[1.3] text-text-secondary">{walk}</span>}
        </p>
      )}
      {crewLine && (
        <div className="flex items-center gap-2.5">
          {faces}
          <p className="min-w-0 text-sm leading-[1.35] text-text-secondary [overflow-wrap:anywhere]">{crewLine}</p>
        </div>
      )}
      {onGuide && (
        <div className="mt-1.5">
          <Button size="lg" fullWidth icon={<ArrowUp aria-hidden="true" />} onClick={onGuide}>
            {GUIDE_BUTTON.guide}
          </Button>
          {timing && <p className="mt-2 text-sm leading-[1.35] text-text-secondary">{timing}</p>}
        </div>
      )}
    </section>
  );
}
