// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useUIStore } from '@festie/shared/stores/uiStore';
import { getInitials, shadeForDaylight } from '@festie/shared/utils';
import type { DockMark, FriendMark } from '@festie/shared/utils/mapDock';
import { cn } from '@/lib/utils';
import Avatar from '../../ui/Avatar';
import { DockRail } from '../../ui/DockParts';
import FestieIcon from '../../ui/FestieIcon';
import AmenityIcon from './AmenityIcon';

/** A friend with an old position: hollow with a dashed ring, as on the map. */
function OldFace({ name }: { name: string }) {
  return (
    <span
      aria-hidden="true"
      className="flex-center h-10 w-10 shrink-0 rounded-full border-2 border-dashed text-base font-semibold text-text-secondary"
      style={{ borderColor: 'var(--color-text-muted)' }}
    >
      {getInitials(name)}
    </span>
  );
}

/** Up to three discs, one over the other. The words beside them hold the count. */
export function DockFaces({ people }: { people: readonly FriendMark[] }) {
  if (!people.length) return null;
  return (
    <span aria-hidden="true" className="flex shrink-0">
      {people.slice(0, 3).map((p, n) => (
        <span key={p.id} style={{ marginLeft: n ? -8 : 0 }}>
          <Avatar name={p.name} size="xs" decorative className="rounded-full ring-2 ring-bg-card" />
        </span>
      ))}
    </span>
  );
}

function ZoneSwatch({ color, noGo }: { color: string; noGo: boolean }) {
  return (
    <svg width="22" height="16" viewBox="0 0 22 16" className="shrink-0" aria-hidden="true">
      <rect x="1.25" y="1.25" width="19.5" height="13.5" rx="3" fill={color} fillOpacity="0.22" stroke={color} strokeWidth="2.5" />
      {noGo && <path d="M5 13 13 3M11 13l8-10" stroke={color} strokeWidth="2.5" />}
    </svg>
  );
}

/** A stored colour as the marks on the map draw it. */
export const stageShade = (color: string, daylight: boolean) => (daylight ? shadeForDaylight(color) : color);

/** The picture at the left of a row (`title` false) or of a card's title. Decorative: the words say the same. */
export default function DockSign({ mark, title = false }: { mark: DockMark; title?: boolean }) {
  const daylight = useUIStore((s) => s.theme) === 'daylight';
  const shade = (color: string) => stageShade(color, daylight);
  switch (mark.kind) {
    case 'stage':
      return <DockRail color={mark.color ? shade(mark.color) : 'var(--color-text-muted)'} height={title ? undefined : 32} />;
    case 'place':
      return <AmenityIcon type={mark.type} size={title ? 26 : 22} />;
    case 'face':
      return mark.old ? <OldFace name={mark.name} /> : <Avatar name={mark.name} decorative />;
    case 'zone':
      return <ZoneSwatch color={shade(mark.color)} noGo={mark.noGo} />;
    case 'meet':
      return <FestieIcon name="meet" className={cn('shrink-0 text-accent-aqua', title ? 'size-7' : 'size-[22px]')} />;
    case 'live':
      return <span aria-hidden="true" className="mx-1 h-2 w-2 shrink-0 rounded-full bg-live-fill" />;
    case 'sos':
      return (
        <svg viewBox="0 0 32 32" className="h-10 w-10 shrink-0" aria-hidden="true">
          <circle cx="16" cy="16" r="16" fill="var(--color-accent-coral-strong)" />
          <text x="16" y="20" textAnchor="middle" fontSize="11" fontWeight="700" fill="white">
            SOS
          </text>
        </svg>
      );
  }
}
