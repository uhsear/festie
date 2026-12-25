// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { ChevronRight } from 'lucide-react';
import { CARD_COPY } from '@festie/shared/constants/mapCopy';
import type { DockAction, DockRow, DockSection, FriendMark } from '@festie/shared/utils/mapDock';
import { sectionHeading } from '@/lib/styles';
import Button from '../../ui/Button';
import { DockRow as Row } from '../../ui/DockParts';
import DockSign, { DockFaces } from './DockSign';
import PeerNudgeButton from './PeerNudgeButton';

/** `from` names the control, so focus can go back to it. */
export type Press = (act: DockAction, from: string) => void;

interface MapRowProps {
  row: DockRow;
  /** The crew's rows and the next closest place end in an arrow, the rows of the list do not. */
  arrow?: boolean;
  /** For the discs of "Maya, Jo and 7 more are here". */
  friends?: readonly FriendMark[];
  crewId?: string;
  press: Press;
}

/** The friends that a row about several of them opens. */
function whoIsIn({ act }: DockRow, friends: readonly FriendMark[]) {
  if (act?.do !== 'view') return [];
  const ids = act.view.kind === 'crew' ? act.view.ids : act.view.kind === 'friend' ? [act.view.id] : [];
  return friends.filter((f) => ids?.includes(f.id));
}

export function MapRow({ row, arrow, friends = [], crewId, press }: MapRowProps) {
  const { act, button, mark, lead } = row;
  if (act?.do === 'nudge' && crewId) return <PeerNudgeButton key={act.userId} row crewId={crewId} userId={act.userId} name={act.name} />;
  if (button) {
    const { act: buttonAct } = button;
    return (
      <Row
        name={
          <span className="flex items-center gap-1.5">
            {mark && <DockSign mark={mark} />}
            <span className="min-w-0">
              {row.title}, <b className="font-semibold">{row.value}</b>
            </span>
          </span>
        }
        end={
          <Button
            variant="utility"
            aria-label={button.name}
            disabled={!buttonAct}
            onClick={buttonAct ? () => press(buttonAct, row.key) : undefined}
          >
            {button.label}
          </Button>
        }
      />
    );
  }
  const isNow = lead === CARD_COPY.nowLead;
  const column = isNow || lead === CARD_COPY.nextLead;
  return (
    <Row
      data-dock-key={row.key}
      sign={mark && <DockSign mark={mark} />}
      lead={column ? <span className={isNow ? 'text-live-text' : 'text-text-secondary'}>{lead}</span> : undefined}
      over={column ? undefined : lead}
      name={
        row.key === 'here' ? (
          // An English sentence, also when it starts with an Arabic name.
          <span dir="ltr" className="flex items-center gap-2.5">
            <DockFaces people={whoIsIn(row, friends)} />
            <span className="min-w-0">{row.title}</span>
          </span>
        ) : (
          row.title
        )
      }
      second={row.detail}
      end={row.value}
      icon={(arrow || !!lead) && !column && act && <ChevronRight className="h-4 w-4 shrink-0 text-text-muted" aria-hidden="true" />}
      onClick={act ? () => press(act, row.key) : undefined}
    />
  );
}

/** Everything on the map as rows, so nobody has to aim at a mark. */
export default function MapList({ sections, press }: { sections: readonly DockSection[]; press: Press }) {
  return sections.map((section) => (
    <section key={section.key} aria-labelledby={`map-list-${section.key}`}>
      <h2 id={`map-list-${section.key}`} className={`${sectionHeading} m-0 px-2 pt-3 pb-1`}>
        {section.title}
      </h2>
      <ul className="m-0 list-none p-0">
        {section.rows.map((row) => (
          <li key={row.key} style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 56px' }}>
            <MapRow row={row} press={press} />
          </li>
        ))}
      </ul>
    </section>
  ));
}
