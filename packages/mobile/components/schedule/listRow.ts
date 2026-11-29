import type { FestivalSet, LineupEntry } from '@festie/shared/types';

export type ListRow =
  | { kind: 'groupHeader'; key: string; label: string; stageColor?: string }
  | { kind: 'earlier'; key: 'earlier'; count: number }
  | { kind: 'set'; key: string; set: FestivalSet }
  /** An act with no set yet; `set` is its lineupEntryCardSet placeholder. */
  | { kind: 'entry'; key: string; entry: LineupEntry; set: FestivalSet };
