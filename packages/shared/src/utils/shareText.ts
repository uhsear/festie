import { COPY } from '../constants/copy';
import { pluralize } from './format';

/**
 * Share-sheet wording for web and mobile, so the same share reads the same on
 * both. Each function returns the sentence only; the caller adds the link last via `withLink`.
 */

/** Put the link on its own last line, where a messaging app makes it tappable. */
export function withLink(text: string, url: string): string {
  return `${text}\n${url}`;
}

/**
 * Native Share.share payload. iOS shows `url` as its own item, so the sentence stays link-free there;
 * Android has no url field, so the link rides in the message. Either way the link appears once.
 */
export function nativeSharePayload(text: string, url: string, isIos: boolean): { message: string; url?: string } {
  return isIos ? { message: text, url } : { message: withLink(text, url) };
}

/** The one sentence every picks share starts from. */
export function picksShareText(festivalName: string): string {
  return `My ${festivalName} picks on Festie`;
}

/** The viewer's grid: festival name, then the pick and stage counts. A count of 0 is left out. */
export function gridShareText(festivalName: string, pickCount: number, stageCount: number): string {
  const counts = [pickCount > 0 ? pluralize(pickCount, 'pick') : null, stageCount > 0 ? pluralize(stageCount, 'stage') : null].filter(Boolean);
  const title = `My ${festivalName} ${pickCount > 0 ? 'picks' : 'schedule'} 🎪`;
  return counts.length > 0 ? `${title}\n${counts.join(' · ')}` : title;
}

/** One personal Festival Wrap card. Only an all-caps kicker is sentence-cased, so a mixed-case name survives. */
export function wrapCardShareText(
  card: { kicker: string; headline: string; sub?: string; dominant?: { value: string; label: string } },
  festivalName: string,
): string {
  // A headline that is the label of the big number needs the number in text: "3 sets rated Fire".
  const headline = card.dominant?.label === card.headline ? `${card.dominant.value} ${card.headline}` : card.headline;
  const kicker = card.kicker === card.kicker.toUpperCase() ? card.kicker.charAt(0) + card.kicker.slice(1).toLowerCase() : card.kicker;
  const lines = [`My ${festivalName} ${COPY.wrap.name}`, `${kicker}: ${headline}`, card.sub];
  return lines.filter(Boolean).join('\n');
}

/** The crew's Crew Wrap: crew name and size. */
export function crewWrapShareText(festivalName: string, crewName: string, memberCount: number): string {
  return `Our ${festivalName} ${COPY.wrap.crewName}\n${crewName} · ${memberCount} in the crew`;
}
