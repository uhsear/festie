// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import type { ReactNode } from 'react';
import { List } from 'lucide-react';
import { MAP_NOTE } from '@festie/shared/constants/mapCopy';
import type { MapDockModel } from '@festie/shared/utils/mapDock';
import { cn } from '../../../lib/utils';
import IconButton from '../../ui/IconButton';

interface MapHeaderProps {
  /** The festival. */
  name: string;
  /** Missing while the map loads: the name then stands where it will stay. */
  model?: MapDockModel;
  /** Opens the list, or closes it. */
  onList?: () => void;
  /** What the person must know about the crew on this map. */
  children?: ReactNode;
}

/** The festival's name over the map, with the button for the list. Beside a panel it is a plate over that panel. */
export default function MapHeader({ name, model, onList, children }: MapHeaderProps) {
  const width = model?.shape.panelWidth ?? null;
  const panel = width !== null;
  const listOpen = model?.view.kind === 'list';
  // The app says "Offline" in one row over every page, so this line is only for your own share.
  const sharing = model?.status?.kind === 'sharing' ? model.status.text : null;
  return (
    <header
      style={panel ? { width } : undefined}
      className={cn(
        'flex items-center gap-1',
        panel
          ? 'm-3 min-h-12 rounded-xl border border-border-edge bg-bg-card px-4 py-2'
          : "relative min-h-12 bg-bg-primary py-1 pr-2 pl-4 after:pointer-events-none after:absolute after:inset-x-0 after:top-full after:h-6 after:bg-[linear-gradient(var(--color-bg-primary),transparent)] after:content-['']",
      )}
    >
      <div className="min-w-0 flex-1">
        <h1 className={cn('line-clamp-2 break-words text-text-primary', model?.shape.form === 'compact' ? 'type-card-name' : 'type-display-sm')}>{name}</h1>
        {sharing && (
          <p className="flex items-center gap-1.5 text-xs text-text-secondary tabular-nums">
            <span className="size-2 shrink-0 rounded-full bg-live-text" aria-hidden="true" />
            {sharing}
          </p>
        )}
        {children}
      </div>
      {onList && !panel && (
        <IconButton icon={<List aria-hidden="true" />} label={listOpen ? MAP_NOTE.showLess : MAP_NOTE.openList} aria-expanded={listOpen} onClick={onList} />
      )}
    </header>
  );
}
