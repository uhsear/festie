// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useEffect, useLayoutEffect, useRef } from 'react';
import { ChevronRight, Download, List } from 'lucide-react';
import { MAP_NOTE, TILE_VALUE } from '@festie/shared/constants/mapCopy';
import { useUIStore } from '@festie/shared/stores/uiStore';
import type { DockAction, DockLine as Line, DockTile as Tile, MapDockModel } from '@festie/shared/utils/mapDock';
import { cn } from '@/lib/utils';
import { DockHandle, DockLine, DockTile } from '../../ui/DockParts';
import FestieIcon from '../../ui/FestieIcon';
import AmenityIcon from './AmenityIcon';
import DockBody from './DockBody';
import { stageShade } from './DockSign';
import MapCrew from './MapCrew';
import MapDockCard from './MapDockCard';
import MapList, { type Press } from './MapList';

export interface MapDockProps {
  /** From `buildMapDock`. Pass `sosInDock: false` on the web, where SOS stands in the tab bar. */
  model: MapDockModel;
  /** For "Looking for you" on a friend's card. The dock sends that push itself. */
  crewId: string;
  /** Px at the top of the map that a header covers. An open list ends below it. */
  top?: number;
  /** Every tap. `view` also closes the dock, with `{ kind: 'rest' }`. `nudge` and `call-911` never arrive: the dock does both. */
  onAct: (act: DockAction) => void;
  /** A card that a mark opened has closed: put the focus back on that mark (`mapPage.focus`). */
  onFocusMark: (id: string) => void;
  /** Px from the bottom of the map to the top of the dock, for the Locate button, the notes, the credit and `covers`. */
  onHeight: (px: number) => void;
}

/** Space round the dock: 8 over the tab bar, 12 for the panel. */
const GAP = { phone: 8, compact: 8, panel: 12 } as const;
const REST = { kind: 'rest' } as const;

function TileIcon({ tile, wide }: { tile: Tile; wide: boolean }) {
  if (tile.type) return <AmenityIcon type={tile.type} size={22} />;
  if (tile.key === 'crew') {
    const ink = tile.value === TILE_VALUE.sharing ? 'text-live-text' : 'text-accent-aqua';
    return <FestieIcon name="crew" className={cn('size-[22px] shrink-0', ink)} />;
  }
  return wide ? (
    // A stage: the truss of the marks on the map.
    <svg viewBox="0 0 24 24" className="size-[22px] shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 20V7a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v13M3 17h18" />
    </svg>
  ) : (
    <List className="size-[22px] shrink-0" aria-hidden="true" />
  );
}

function Tiles({ tiles, press }: { tiles: readonly Tile[]; press: Press }) {
  if (!tiles.length) return null;
  const wide = tiles.length <= 2;
  return (
    <div
      className={cn(
        'grid shrink-0',
        wide && 'auto-cols-fr grid-flow-col gap-2 pb-1',
        !wide && (tiles.some((t) => t.key === 'list') || tiles.length > 5 ? 'grid-cols-3 gap-y-0.5' : 'grid-flow-col justify-between'),
      )}
    >
      {tiles.map((tile) => (
        <DockTile
          key={tile.key}
          data-dock-key={`tile:${tile.key}`}
          icon={<TileIcon tile={tile} wide={wide} />}
          label={tile.label}
          value={tile.value}
          wide={wide}
          onClick={() => press(tile.act, `tile:${tile.key}`)}
        />
      ))}
    </div>
  );
}

function railOf({ kind, color }: Line, daylight: boolean): string | undefined {
  if (kind === 'sos') return 'var(--color-accent-coral-strong)';
  if (kind === 'meeting') return 'var(--color-accent-aqua)';
  if (kind !== 'next') return undefined;
  return color ? stageShade(color, daylight) : 'var(--color-text-muted)';
}

function FirstLine({ line, slim, press }: { line: Line; slim: boolean; press: Press }) {
  const { act } = line;
  const daylight = useUIStore((s) => s.theme) === 'daylight';
  const Icon = line.kind === 'save' ? Download : ChevronRight;
  return (
    <DockLine
      data-dock-key="line"
      rail={railOf(line, daylight)}
      cap={line.cap}
      lead={line.lead}
      urgent={line.urgent}
      name={line.title}
      second={line.sub}
      slim={slim}
      icon={act && <Icon className={cn('h-4 w-4 shrink-0', line.kind === 'save' ? 'text-accent-aqua' : 'text-text-muted')} aria-hidden="true" />}
      onClick={act ? () => press(act, 'line') : undefined}
    />
  );
}

/** Closes an open card or list on Escape, but not when the key belongs to a dialog on top. */
function useEscape(active: boolean, close: () => void) {
  const latest = useRef(close);
  useLayoutEffect(() => {
    latest.current = close;
  });
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (e.target instanceof Element && e.target.closest('[role="dialog"], [role="alertdialog"], [aria-modal="true"]')) return;
      latest.current();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [active]);
}

/**
 * The dock at the bottom of the festival map, or the panel at its left from 700 px. Display only: the owner keeps the
 * view, the location and the routes, builds the model with `buildMapDock` and answers `onAct`.
 * Render it inside the positioned box of the map.
 */
export default function MapDock({ model, crewId, top = 0, onAct, onFocusMark, onHeight }: MapDockProps) {
  const { view, shape, tiles, line, card, crew, sections, marks } = model;
  const panel = shape.form === 'panel';
  // The wide panel has room for the list at all times, so "at rest" it shows the list and needs no handle.
  const pinned = (shape.panelWidth ?? 0) >= 360;
  const open = card ?? crew;
  const listed = !open && (pinned || view.kind === 'list');
  const mode = open ? JSON.stringify(view) : listed ? 'list' : 'rest';

  const dock = useRef<HTMLElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const pressed = useRef<string | null>(null);
  const opener = useRef<string | null>(null);
  const last = useRef({ mode, mark: marks.selected });
  /** The control of the dock that has the focus. */
  const held = useRef<Element | null>(null);

  const press: Press = (act, from) => {
    // A tap that opens nothing here ("Save the map") is not what opens the next card.
    if (act.do === 'view') pressed.current = from;
    onAct(act);
  };
  const close = () => onAct({ do: 'view', view: REST });
  const toList = () => press({ do: 'view', view: { kind: 'list' } }, 'handle');
  useEscape(!!open || (listed && !pinned), close);

  const gap = GAP[shape.form];
  const report = useRef<(height: number) => void>(() => {});
  useLayoutEffect(() => {
    report.current = (height) => onHeight(height + gap);
  });
  useLayoutEffect(() => {
    const content = inner.current!;
    // The new content is there at once and only the height eases. The border is 2 px.
    const fit = () => {
      const height = content.offsetHeight + 2;
      dock.current!.style.height = `${height}px`;
      report.current(height);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(content);
    return () => observer.disconnect();
  }, [gap]);

  // Focus: to the title of a card that opens, and back to what opened it. Live data moves it only when the control
  // that has it goes away.
  useLayoutEffect(() => {
    const before = last.current;
    last.current = { mode, mark: marks.selected };
    const lost = () => !document.activeElement || document.activeElement === document.body;
    const gone = !!held.current && !held.current.isConnected;
    if (gone) held.current = null;
    if (before.mode === mode) {
      if (gone && lost()) (title.current ?? dock.current!.querySelector('button'))?.focus({ preventScroll: true });
      return;
    }
    const from = pressed.current;
    pressed.current = null;
    if (open) {
      if (before.mode === 'list' || before.mode === 'rest') opener.current = from;
      title.current?.focus({ preventScroll: true });
      return;
    }
    if (!lost()) return;
    const buttons = [...dock.current!.querySelectorAll<HTMLElement>('button')];
    const back = buttons.find((b) => !!opener.current && b.dataset.dockKey === opener.current);
    opener.current = null;
    if (back) return back.focus();
    if (before.mark) onFocusMark(before.mark);
    if (lost()) buttons[0]?.focus({ preventScroll: true });
  });

  const slim = shape.form === 'compact';
  // The panel always shows the list, so a tile or a line that only opens it says nothing there.
  const opensList = (act: DockAction | null) => act?.do === 'view' && act.view.kind === 'list';
  const listTiles = pinned ? tiles.filter((t) => !opensList(t.act)) : shape.large || tiles.length <= 2 ? [] : tiles;
  const firstLine = <FirstLine line={line} slim={slim} press={press} />;

  const room = panel || !open ? '100cqh' : `max(230px, ${shape.large ? (slim ? 100 : 80) : 54}cqh)`;
  const shared = { offerAsRow: slim, friends: marks.friends, crewId, titleRef: title, press, onClose: close };
  return (
    <div
      className="pointer-events-none absolute"
      style={{ top, bottom: gap, left: gap, right: panel ? undefined : gap, width: shape.panelWidth ?? undefined, zIndex: 3, containerType: 'size' }}
    >
      <section
        ref={dock}
        aria-label="Find on the map"
        onFocus={(e) => {
          held.current = e.target;
        }}
        onBlur={(e) => {
          // When only the window loses the focus, the control keeps it.
          if (document.activeElement !== e.target) held.current = null;
        }}
        className="pointer-events-auto absolute inset-x-0 bottom-0 rounded-xl border border-border-edge bg-bg-card text-text-primary shadow-lg"
        style={{ transition: 'height var(--duration-spatial-med) var(--ease-out)' }}
      >
        {!pinned && (
          <DockHandle
            data-dock-key="handle"
            label={listed ? MAP_NOTE.showLess : MAP_NOTE.openList}
            onPress={listed ? close : toList}
            onSwipe={(way) => {
              if (way === 'up' && !listed) toList();
              if (way === 'down' && (listed || open)) close();
            }}
          />
        )}
        <div className="absolute inset-0 overflow-hidden rounded-xl">
          <div
            ref={inner}
            className="absolute inset-x-0 bottom-0 flex flex-col overflow-y-auto overscroll-contain px-2 pb-2"
            style={{ paddingTop: pinned ? 10 : 18, maxHeight: `calc(${listed ? '100cqh - 24px' : room} - 2px)` }}
          >
            {crew ? (
              <MapCrew key={mode} card={crew} {...shared} />
            ) : card ? (
              <MapDockCard key={mode} card={card} {...shared} />
            ) : listed ? (
              <>
                <Tiles tiles={listTiles} press={press} />
                {sections.length > 0 && (
                  <DockBody>
                    <MapList sections={sections} press={press} />
                  </DockBody>
                )}
                {!opensList(line.act) && firstLine}
              </>
            ) : slim ? (
              <>
                {firstLine}
                <Tiles tiles={tiles} press={press} />
              </>
            ) : (
              <>
                <Tiles tiles={tiles} press={press} />
                {firstLine}
              </>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
