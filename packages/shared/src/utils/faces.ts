import { normalizeIdentityName } from './colors';
import { joinNames } from './polls';

/** One person in a FaceStack. */
export interface FacePerson {
  name?: string;
  image?: string | null;
  /** Their position is old or unsure: a dashed ring. */
  old?: boolean;
}

/** Three discs at most: the people themselves, or the first ones and a disc with the rest as a number. */
export function faceStack<T>(people: T[], max = 3): { shown: T[]; more: string | null } {
  if (people.length <= max) return { shown: people, more: null };
  const shown = people.slice(0, max - 1);
  const rest = people.length - shown.length;
  // Three characters are what fits into the disc.
  return { shown, more: rest > 99 ? '99+' : `+${rest}` };
}

/** The spoken line of a stack holds every name, also those behind the number. */
export const faceStackLabel = (people: FacePerson[]): string => joinNames(people.map((p) => normalizeIdentityName(p.name)));
