import { COPY } from '../constants/copy';
import { formatSpan } from './formatSpan';
import type { SetStatus } from './setStatus';

/** What a StatusWord says. Each kind has one sign and one ink, the same on web and phone. */
export type StatusWordKind = 'live' | 'soon' | 'later' | 'over' | 'waiting' | 'draft' | 'done' | 'failed';

/** The kind for the status of a set. `soon` runs up to 30 minutes before the start (setStatus.ts). */
export const SET_STATUS_WORD: Record<SetStatus, StatusWordKind> = {
  live: 'live',
  soon: 'soon',
  upcoming: 'later',
  later: 'later',
  past: 'over',
  tba: 'over',
};

/** The words of a clash: "30 min clash with Gamma". Without a full minute it names no length. */
export function clashWords(minutes?: number | null, withName?: string): string {
  const span = minutes != null && Math.round(minutes) > 0 ? `${formatSpan(Math.round(minutes))} clash` : COPY.clash.badge;
  return withName ? `${span} with ${withName}` : span;
}
