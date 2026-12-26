// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useEffect, useState, type Ref } from 'react';
import { ArrowUp, LocateFixed, Share2, X } from 'lucide-react';
import { MAP_COPY, placeShareText, type MapPlace } from '@festie/shared/utils';
import type { DockAction, DockButton, DockCard, FriendMark } from '@festie/shared/utils/mapDock';
import Button, { buttonClasses } from '../../ui/Button';
import FestieIcon from '../../ui/FestieIcon';
import IconButton from '../../ui/IconButton';
import { shareOrCopy } from '../../../lib/share';
import DockSign from './DockSign';
import { MapRow, type Press } from './MapList';
import DockBody from './DockBody';

interface MapDockCardProps {
  card: DockCard;
  friends: readonly FriendMark[];
  crewId: string;
  /** The rows of the crew view end in an arrow. */
  arrows?: boolean;
  /** The second button is a row: in the crew view, and on the smallest screens, where two buttons do not fit. */
  offerAsRow?: boolean;
  titleRef: Ref<HTMLHeadingElement>;
  press: Press;
  onClose: () => void;
}

/** The act that people opened the card for is filled. An offer that shares or makes something is an outline. */
const FILLED = new Set<DockAction['do'] | undefined>(['guide', 'directions', 'locate', 'open-settings', 'call-911']);

const ICONS: Partial<Record<DockAction['do'], React.ReactNode>> = {
  guide: <ArrowUp aria-hidden="true" />,
  locate: <LocateFixed aria-hidden="true" />,
  'use-my-spot': <LocateFixed aria-hidden="true" />,
  'meet-here': <FestieIcon name="meet" />,
};

function LastRowButton({ button, main, press }: { button: DockButton; main?: boolean; press: Press }) {
  // Not `button.name`: a spoken name must hold the words on the button.
  const { act, label } = button;
  const variant = main && (!act || FILLED.has(act.do)) ? 'primary' : 'secondary';
  // The main button takes four parts of the free width and the second one takes one. The height stops
  // growing where the words in it do, so the rows above keep their room at large text.
  const style = { flex: main ? '4 1 auto' : '1 1 auto', minHeight: 'min(3.25rem, 67.6px)' };
  if (act?.do === 'call-911') {
    return (
      <a href="tel:911" className={buttonClasses({ variant, size: 'lg' })} style={style}>
        {label}
      </a>
    );
  }
  return (
    <Button
      variant={variant}
      size="lg"
      style={style}
      icon={act ? ICONS[act.do] : undefined}
      // Not `disabled`, which takes the focus away while the phone looks for a position.
      isLoading={!act}
      loadingLabel={label}
      onClick={act ? () => press(act, 'last-row') : undefined}
    >
      {label}
    </Button>
  );
}

/** "3 min" leads and "walk" follows in the quiet line, whatever the shared words put round them. */
function splitWalk(walk: string | undefined): [answer: string, rest: string] | null {
  const parts = walk && /^(.*\d\S* \S+)\s*(.*)$/.exec(walk);
  return parts ? [parts[1]!, parts[2]!] : null;
}

function SharePlace({ place }: { place: MapPlace }) {
  const [result, setResult] = useState<'copied' | 'failed' | null>(null);
  useEffect(() => {
    if (!result) return;
    const id = setTimeout(() => setResult(null), 2000);
    return () => clearTimeout(id);
  }, [result]);
  const share = async () => {
    const text = placeShareText(place);
    const done = await shareOrCopy({ text }, text);
    if (done === 'copied' || done === 'failed') setResult(done);
  };
  return (
    <>
      {/* Always mounted: a live region that comes with its words is often not read. */}
      <span role="status" className={result ? 'self-center text-sm text-text-secondary' : 'sr-only'}>
        {result ? (result === 'copied' ? MAP_COPY.copied : MAP_COPY.copyFailed) : ''}
      </span>
      <IconButton label={MAP_COPY.share} icon={<Share2 aria-hidden="true" />} onClick={() => void share()} className={ROUND} />
    </>
  );
}

/** The offer stands under the calls for help and over everything else in the crew view, and last on a card. */
function withOfferAsRow(card: DockCard, first: boolean): DockCard {
  const { side, rows } = card;
  if (!side) return card;
  const calls = first ? rows.filter((r) => r.mark?.kind === 'sos') : rows;
  const others = rows.filter((r) => !calls.includes(r));
  const offer = { key: 'offer', mark: { kind: 'meet' as const }, title: side.name ?? side.label, act: side.act };
  return { ...card, rows: [...calls, offer, ...others], side: null };
}

/** Fixed px, like the title beside them: in rem they would take its room at large text. */
const ROUND = 'min-h-[44px] min-w-[44px] shrink-0 [&_svg]:size-[20px]';

/** One open thing: what it is, how far it is, what to know, and what to do in the last row. */
export default function MapDockCard({ card: given, friends, crewId, arrows, offerAsRow, titleRef, press, onClose }: MapDockCardProps) {
  const card = offerAsRow ? withOfferAsRow(given, !!arrows) : given;
  const walk = splitWalk(card.walk);
  const { main, side } = card;
  return (
    <>
      <div className="flex shrink-0 items-start">
        <div className="flex min-w-0 flex-1 items-start gap-3 pt-1.5 pl-2">
          {card.mark && <DockSign mark={card.mark} title />}
          <div className="min-w-0 flex-1">
            <h2
              ref={titleRef}
              tabIndex={-1}
              data-focus-sink
              dir="auto"
              title={card.title}
              className="type-display-sm m-0 line-clamp-2 break-words text-text-primary"
              // 140 % is the most that fits beside the two round buttons.
              style={{ fontSize: 'min(1.25rem, 28px)' }}
            >
              {card.title}
            </h2>
            {(walk || card.sub) && (
              <p className="m-0 mt-1 flex flex-wrap items-baseline gap-x-3 text-sm text-text-secondary">
                {walk && (
                  <>
                    <b className="type-display-lg tabular-nums text-text-primary" style={{ fontSize: 'min(2rem, 41.6px)' }}>
                      {walk[0]}
                    </b>{' '}
                  </>
                )}
                <span>{[walk?.[1], card.sub].filter(Boolean).join(', ')}</span>
              </p>
            )}
          </div>
        </div>
        {card.share && <SharePlace key={card.share.id} place={card.share} />}
        <IconButton label={MAP_COPY.close} icon={<X aria-hidden="true" />} onClick={onClose} className={ROUND} />
      </div>
      {card.rows.length > 0 && (
        <DockBody>
          <ul className="m-0 list-none p-0">
            {card.rows.map((row) => (
              <li key={row.key}>
                <MapRow row={row} arrow={arrows} friends={friends} crewId={crewId} press={press} />
              </li>
            ))}
          </ul>
        </DockBody>
      )}
      {(main || side) && (
        // Wrapped backwards: a second button that does not fit stands over the main one, never under it.
        <div className="mt-2 flex shrink-0 gap-2" style={{ flexWrap: 'wrap-reverse' }}>
          {main && <LastRowButton button={main} main press={press} />}
          {side && <LastRowButton button={side} press={press} />}
        </div>
      )}
    </>
  );
}
