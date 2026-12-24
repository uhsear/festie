import type { FestivalSet, LineupEntry } from '@festie/shared/types';

export type ListRow =
  | { kind: 'groupHeader'; key: string; label: string; stageColor?: string }
  | { kind: 'earlier'; key: 'earlier'; count: number }
  | { kind: 'set'; key: string; set: FestivalSet }
  /** An act with no set yet; `set` is its lineupEntryCardSet placeholder. */
  | { kind: 'entry'; key: string; entry: LineupEntry; set: FestivalSet };

export type CardRow = Extract<ListRow, { kind: 'set' | 'entry' }>;
/** A list row as drawn: on a wide screen, neighbouring cards share one. */
export type GridRow = ListRow | { kind: 'cells'; key: string; items: CardRow[] };
