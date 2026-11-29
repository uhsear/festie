import { crewAwardLabel } from '../constants/copy';
import type { CrewWrapData } from '../types/crewWrap';

export interface CrewAwardRow {
  userId: string;
  /** "You" for the viewer, else the member's name. */
  name: string;
  label: string;
}

/** Rows for the Crew awards list: the viewer's own first, kinds this app cannot word left out. */
export function crewAwardRows(awards: CrewWrapData['awards'], myUserId: string | undefined): CrewAwardRow[] {
  const rows: CrewAwardRow[] = [];
  for (const a of awards ?? []) {
    const label = crewAwardLabel(a.kind, a.count);
    if (label) rows.push({ userId: a.userId, name: a.userId === myUserId ? 'You' : a.name, label });
  }
  return rows.sort((x, y) => Number(y.userId === myUserId) - Number(x.userId === myUserId));
}
