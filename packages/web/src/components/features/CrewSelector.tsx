import React, { useState, useRef, useEffect, useCallback, useMemo, useId } from 'react';
import type { Crew, Festival } from '@festie/shared/types';
import { festivalLabel, groupCrewsByFestival } from '@festie/shared/utils';
import { ChevronDown, Loader2, Plus, LogIn, Check } from 'lucide-react';
import Button from '../ui/Button';
import { cn } from '@/lib/utils';
import { useHaptics } from '@/hooks/useHaptics';
import { useExit } from '@/hooks/useExit';

interface CrewSelectorProps {
  crews: Crew[];
  selectedCrewId?: string;
  onSelectCrew: (crewId: string) => void;
  onCreateCrew: () => void;
  onJoinCrew: () => void;
  festivals?: Festival[];
  currentFestivalId?: string | null;
  /** Printed after the festival so the switcher also says how big the crew is. */
  memberCount?: number;
  /** A crew switch is in flight: the trigger shows a spinner and aria-busy. */
  switching?: boolean;
}

const memberTotal = (crew: Crew) => crew.memberCount ?? crew.members?.length ?? 0;

export default function CrewSelector({
  crews,
  selectedCrewId,
  onSelectCrew,
  onCreateCrew,
  onJoinCrew,
  festivals = [],
  currentFestivalId,
  memberCount,
  switching = false,
}: CrewSelectorProps) {
  const [isOpen, setIsOpen] = useState(false);
  const panel = useExit(isOpen);
  const panelId = useId();
  const selectedCrew = crews.find((c) => c.id === selectedCrewId) || crews[0];
  const groups = useMemo(
    () => groupCrewsByFestival(crews, festivals, currentFestivalId),
    [crews, festivals, currentFestivalId],
  );
  const selectedFestival = festivals.find((f) => f.id === selectedCrew?.festivalId);
  const { tap, select } = useHaptics();
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  // Close on click outside
  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  // Focus the selected crew when opened (else the first control); return focus to trigger on close
  useEffect(() => {
    if (isOpen) {
      requestAnimationFrame(() => {
        const start =
          panelRef.current?.querySelector<HTMLElement>('[role="option"][aria-selected="true"]') ??
          panelRef.current?.querySelector<HTMLElement>(
            'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
          );
        start?.focus();
      });
    }
  }, [isOpen]);

  const close = useCallback(() => {
    setIsOpen(false);
    triggerRef.current?.focus();
  }, []);

  // Focus trap inside dropdown when open
  const handlePanelKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Escape') {
        close();
        e.stopPropagation();
        return;
      }
      if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) && panelRef.current) {
        const options = Array.from(panelRef.current.querySelectorAll<HTMLElement>('[role="option"]'));
        if (options.length === 0) return;
        e.preventDefault();
        const at = options.indexOf(document.activeElement as HTMLElement);
        const next =
          e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? options.length - 1
              : e.key === 'ArrowDown'
                ? (at + 1) % options.length
                : (at <= 0 ? options.length : at) - 1;
        options[next]!.focus();
        return;
      }
      if (e.key !== 'Tab' || !panelRef.current) return;
      const focusable = panelRef.current.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      );
      if (focusable.length === 0) return;
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    },
    [close],
  );

  return (
    <div className="relative" ref={containerRef}>
      <button
        ref={triggerRef}
        onClick={() => {
          tap();
          setIsOpen(!isOpen);
        }}
        aria-expanded={isOpen}
        aria-busy={switching || undefined}
        aria-haspopup="dialog"
        aria-controls={isOpen ? panelId : undefined}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && isOpen) {
            close();
            e.stopPropagation();
          }
        }}
        className={cn(
          'w-full px-3 py-2 min-h-11 rounded-xl font-semibold transition-colors',
          'bg-bg-card border border-border text-text-primary',
          'hover:border-border-light active:bg-bg-card-hover flex items-center justify-between',
        )}
      >
        <span className="min-w-0 text-left">
          <span className="sr-only">Select crew: </span>
          <span className="block truncate text-xl font-display font-bold">{selectedCrew?.name || 'Select Crew'}</span>
          {(selectedFestival || memberCount !== undefined) && (
            <span className="block truncate text-sm font-normal text-text-secondary">
              {[
                selectedFestival ? festivalLabel(selectedFestival, festivals) : null,
                memberCount === undefined ? null : `${memberCount} ${memberCount === 1 ? 'member' : 'members'}`,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          )}
        </span>
        {switching ? (
          <>
            <span className="sr-only" role="status">Switching crew…</span>
            <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
          </>
        ) : (
          <ChevronDown className={cn('w-4 h-4 transition-transform', isOpen && 'rotate-180')} aria-hidden="true" />
        )}
      </button>

      {panel.mounted && (
        // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Escape, arrows and Tab bubble up from the child buttons
        <div
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-label="Switch crew"
          onKeyDown={handlePanelKeyDown}
          data-state={panel.state}
          inert={!isOpen}
          aria-hidden={!isOpen || undefined}
          className={cn(
            'absolute top-full mt-1 left-0 right-0 z-[var(--z-modal)]',
            'bg-bg-secondary border border-border rounded-xl overflow-hidden',
            'shadow-lg',
            'menu-pop origin-top',
          )}
        >
          {crews.length > 0 && (
            <div role="listbox" aria-label="Crew list" className="max-h-64 overflow-y-auto overscroll-contain">
              {groups.map((group) => {
                const options = group.crews.map((crew) => (
                  <button
                    key={crew.id}
                    role="option"
                    aria-selected={selectedCrewId === crew.id}
                    onClick={() => {
                      select();
                      onSelectCrew(crew.id);
                      close();
                    }}
                    className={cn(
                      'w-full px-4 py-2.5 text-left font-semibold transition-colors border-b border-border last:border-b-0',
                      selectedCrewId === crew.id
                        ? 'bg-accent-aqua/20 text-accent-aqua active:bg-accent-aqua/30'
                        : 'text-text-primary hover:bg-bg-card active:bg-bg-card-hover',
                    )}
                  >
                    <span className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate">{crew.name}</span>
                      {memberTotal(crew) > 0 && (
                        <span className="shrink-0 text-xs font-normal text-text-secondary">
                          {memberTotal(crew)}
                          <span className="sr-only"> {memberTotal(crew) === 1 ? 'member' : 'members'}</span>
                        </span>
                      )}
                      {selectedCrewId === crew.id && <Check className="w-4 h-4 shrink-0" aria-hidden="true" />}
                    </span>
                  </button>
                ));
                if (!group.label) return <React.Fragment key="unknown">{options}</React.Fragment>;
                return (
                  <div
                    key={group.festivalId}
                    role="group"
                    aria-label={group.label}
>
                    <div className="px-4 pt-2 pb-1 type-caption font-semibold uppercase tracking-wide text-text-muted">
                      {group.status === 'past' ? `${group.label} · Past` : group.label}
                    </div>
                    {options}
                  </div>
                );
              })}
            </div>
          )}

          <div className="border-t border-border p-1.5 space-y-1.5">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                onCreateCrew();
                close();
              }}
              className="w-full flex items-center gap-2 justify-center"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Create crew
            </Button>

            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                onJoinCrew();
                close();
              }}
              className="w-full flex items-center gap-2 justify-center"
            >
              <LogIn className="w-4 h-4" aria-hidden="true" />
              Join with code
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
