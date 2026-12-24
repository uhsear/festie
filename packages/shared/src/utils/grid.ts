/**
 * Shared constants and utility functions for the timeline grid view.
 */
import { formatTimeCompact, minutesToTime } from './format';

/** An hour label for the time axis: "9 PM", or "21:00" on a 24-hour clock. Minutes past midnight wrap. */
export function fmtHour(totalMin: number): string {
  return formatTimeCompact(minutesToTime(totalMin % 1440));
}

export interface GridBounds {
  lo: number;
  hi: number;
  span: number;
}

export interface HourMark {
  m: number;
  px: number;
}
