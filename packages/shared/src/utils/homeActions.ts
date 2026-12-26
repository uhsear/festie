import type { FestivalPhase } from './festivalTime';
import { COPY } from '../constants/copy';
import { balanceCents } from './crewBadge';

export type HomeActionKey = 'first-pick' | 'crew' | 'find' | 'wrap' | 'settle';
export interface HomeAction {
  key: HomeActionKey;
  kind: 'link' | 'hint';
  label: string;
  a11y: string;
}

const CREW: HomeAction = { key: 'crew', kind: 'link', label: 'Create or join a crew', a11y: 'Create or join a crew' };

/** The next useful steps for the schedule band. Empty when there is nothing to do. */
export function getHomeActions(input: {
  phase: FestivalPhase | null;
  signedIn: boolean;
  pickCount: number;
  hasCrew: boolean;
  /** My balance in this festival's crew; null while it is not known, or when nothing can be settled. */
  myBalance: number | null;
}): HomeAction[] {
  const { phase, signedIn, pickCount, hasCrew, myBalance } = input;
  if (!signedIn || !phase) return [];
  const actions: HomeAction[] = [];
  if (phase === 'pre') {
    if (pickCount === 0) {
      actions.push({
        key: 'first-pick',
        kind: 'hint',
        label: 'Pick your first sets below',
        a11y: 'Pick your first sets below',
      });
    }
    if (!hasCrew) actions.push(CREW);
  } else if (phase === 'live') {
    actions.push(
      hasCrew ? { key: 'find', kind: 'link', label: COPY.find.action, a11y: 'Find your crew on the map' } : CREW,
    );
  } else {
    // With nothing picked, either the crew's Wrap or my own (caught sets) can open, so the label stays neutral.
    const wrap = pickCount === 0 ? COPY.wrap.openNeutral : COPY.wrap.open;
    actions.push({ key: 'wrap', kind: 'link', label: wrap, a11y: wrap });
    if (balanceCents(myBalance) !== 0) {
      actions.push({ key: 'settle', kind: 'link', label: 'Settle up with your crew', a11y: 'Settle up with your crew' });
    }
  }
  return actions;
}
