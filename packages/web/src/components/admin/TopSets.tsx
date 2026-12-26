import React from 'react';
import { PANEL_CLASS } from './adminStyles';

interface TopSet {
  artist: string;
  pickCount: number;
  festivalName?: string;
  dayLabel?: string | null;
}

interface TopSetsProps {
  sets: TopSet[];
  maxPicks?: number;
}

export default function TopSets({ sets, maxPicks }: TopSetsProps) {
  if (sets.length === 0) return null;

  const max = maxPicks ?? sets.reduce((m, s) => Math.max(m, s.pickCount), 1);

  return (
    <div>
      <h2 className="type-heading text-text-primary mb-4">Most-picked sets (top 20)</h2>
      <div className={`${PANEL_CLASS} backdrop-blur-xl p-4 space-y-3`}>
        {sets.map((s, i) => (
          <div key={`${s.artist}-${i}`} className="flex items-center gap-3">
            <div className="text-sm font-bold text-text-muted min-w-6">{i + 1}</div>
            <div className="flex-1 min-w-0">
              <div className="text-sm text-text-primary mb-1 truncate">{s.artist}</div>
              {s.festivalName && (
                <div className="text-xs text-text-muted mb-1 truncate">
                  {s.dayLabel ? `${s.festivalName} · ${s.dayLabel}` : s.festivalName}
                </div>
              )}
              <div className="h-2 rounded-full bg-bg-primary/30 overflow-hidden">
                <div
                  style={{ transform: `scaleX(${max > 0 ? s.pickCount / max : 0})` }}
                  className="h-full w-full origin-left bg-accent-aqua forced-colors:bg-[Highlight] transition-transform duration-(--duration-med) ease-(--ease-out) motion-reduce:transition-none"
                />
              </div>
            </div>
            <div className="text-sm font-medium text-text-muted min-w-12 text-right">{s.pickCount}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
