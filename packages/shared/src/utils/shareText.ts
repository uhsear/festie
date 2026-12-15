import { COPY } from '../constants/copy';
import { formatTime, pluralize } from './format';

/**
 * Share-sheet wording for web and mobile, so the same share reads the same on
 * both. Each function returns the sentence only; the caller adds the link last via `withLink`.
 */

/** Put the link on its own last line, where a messaging app makes it tappable. */
export function withLink(text: string, url: string): string {
  return `${text}\n${url}`;
}

/** "Catch Artist — Festival at 9:00 PM 🎶". The time is left out when unknown. */
export function setShareText(artistName: string, festivalName?: string | null, startTime?: string | null): string {
  const fest = festivalName ? ` — ${festivalName}` : '';
  const time = startTime ? ` at ${formatTime(startTime)}` : '';
  return `Catch ${artistName}${fest}${time} 🎶`;
}

/** The viewer's grid: festival name, their pick count when they have picks, and the stage count. */
export function gridShareText(festivalName: string, pickCount: number, stageCount: number): string {
  const counts = [pickCount > 0 ? pluralize(pickCount, 'pick') : null, pluralize(stageCount, 'stage')];
  return `My ${festivalName} picks 🎪\n${counts.filter(Boolean).join(' · ')}`;
}

/** One personal Festival Wrap card. Only an all-caps kicker is sentence-cased, so a mixed-case name survives. */
export function wrapCardShareText(
  card: { kicker: string; headline: string; sub?: string },
  festivalName: string,
): string {
  const kicker = card.kicker === card.kicker.toUpperCase() ? card.kicker.charAt(0) + card.kicker.slice(1).toLowerCase() : card.kicker;
  const lines = [`My ${festivalName} ${COPY.wrap.name}`, `${kicker}: ${card.headline}`, card.sub];
  return lines.filter(Boolean).join('\n');
}

/** The crew's Crew Wrap: crew name and size. */
export function crewWrapShareText(festivalName: string, crewName: string, memberCount: number): string {
  return `Our ${festivalName} ${COPY.wrap.crewName}\n${crewName} · ${memberCount} in the crew`;
}
