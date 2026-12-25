import { useState, type ReactNode } from 'react';
import { MoreVertical } from 'lucide-react';
import { CREW_LEAD_COPY } from '@festie/shared/constants/crewLeadCopy';
import { cn } from '../../lib/utils';
import IconButton from '../ui/IconButton';

interface CrewLeadProps {
  /** Decorative sign before the title. An svg is drawn at 20px. Colour it only when it is the flag. */
  sign?: ReactNode;
  /** The heading. Leave it out when the figure is the whole answer ("All settled up"). */
  title?: string;
  /** A small title above the figure, for an answer that is all in the figure ("You are owed"). */
  small?: boolean;
  /** A few quiet words about the title: "Next meeting point". */
  tag?: string;
  /** The one big answer: "8:00 PM", "in 12 days", "$158.16". */
  figure?: ReactNode;
  /** What stands on the line of the figure: "in 49 min, 6 min walk". */
  unit?: ReactNode;
  /** One QuietFact or more, or one plain line. */
  facts?: ReactNode;
  /** The faces (FaceStack, size 24) and who they are. */
  people?: { faces: ReactNode; words: string };
  /** Opens the sheet of the three dots. */
  onMenu?: () => void;
  /** The ActionRow. With `inline`, one Button. */
  actions?: ReactNode;
  /** The title and one button on one line. */
  inline?: boolean;
}

/**
 * The answer at the top of a crew page: a title, one big figure, quiet facts and the last row. No box and no line.
 * utils/crewLead.ts in @festie/shared decides what leads. The mobile twin has the same props.
 */
export default function CrewLead({ sign, title, small, tag, figure, unit, facts, people, onMenu, actions, inline }: CrewLeadProps) {
  // The words fade in when another answer takes the lead. The first one, and a figure that counts down, just stand there.
  const answer = title ?? '';
  const [lead, setLead] = useState({ answer, changed: false });
  if (lead.answer !== answer) setLead({ answer, changed: true });
  const fade = lead.changed && 'transition-opacity duration-(--duration-fast) starting:opacity-0';

  const Figure = title ? 'p' : 'h2';
  return (
    <section className={cn('pt-6', inline && 'flex flex-wrap items-center gap-3')}>
      <div className={cn('flex items-start', inline && 'min-w-0 flex-[1_1_auto]')}>
        <div key={`title ${answer}`} className={cn('flex min-w-0 flex-1 flex-wrap items-center gap-x-3 text-sm text-text-secondary', fade)}>
          {title && (
            <h2
              className={cn(
                'mr-auto flex min-w-0 items-start gap-2 [overflow-wrap:anywhere]',
                small ? 'text-sm font-semibold' : 'type-display-sm text-text-primary',
              )}
            >
              {sign && (
                <span aria-hidden="true" className="flex h-[1lh] shrink-0 items-center [&_svg]:size-5">
                  {sign}
                </span>
              )}
              <span className="min-w-0">{title}</span>
            </h2>
          )}
          {tag && <p className="min-w-0">{tag}</p>}
        </div>
        {/* 44px to tap, in the height of the title line. The dots end at the edge of the page column. */}
        {onMenu && (
          <IconButton
            icon={<MoreVertical />}
            label={CREW_LEAD_COPY.menu(title ?? '')}
            aria-haspopup="dialog"
            onClick={onMenu}
            className="-my-2.5 -mr-3 shrink-0"
          />
        )}
      </div>
      {(figure || facts || people) && (
        <div key={`answer ${answer}`} className={cn('min-w-0', fade)}>
          {figure && (
            <div className={cn('flex flex-wrap items-baseline gap-x-2.5 text-sm text-text-secondary', title && !small && 'mt-2')}>
              <Figure className="type-display-lg min-w-0 tabular-nums text-text-primary [overflow-wrap:anywhere]">{figure}</Figure>
              {unit && <div className="min-w-0">{unit}</div>}
            </div>
          )}
          {facts && <div className={cn('grid justify-items-start gap-1.5 text-sm text-text-secondary', !inline && 'mt-2')}>{facts}</div>}
          {people && (
            <div className="mt-2 flex items-center gap-2.5 text-sm text-text-secondary">
              {/* The words say who it is, so the names are not read twice. */}
              <span aria-hidden="true" className="shrink-0">
                {people.faces}
              </span>
              <p className="min-w-0 [overflow-wrap:anywhere]">{people.words}</p>
            </div>
          )}
        </div>
      )}
      {actions && <div className={cn(!inline && 'mt-4')}>{actions}</div>}
    </section>
  );
}
