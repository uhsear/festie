import { useEffect, useState } from 'react';
import { useCrewStore } from '../stores/crewStore';

/**
 * My balance for the crew wrap-up card, loaded once the festival is over.
 * "All settled up" is only true once this crew's balances loaded, so `balance` stays null until then.
 * It lives apart from useDayOf.ts, which re-exports it: the lineup page needs it without the crew whereabouts code.
 */
export function useWrapUpBalance(
  crewId: string | undefined,
  after: boolean,
  userId: string | undefined,
): { balance: number | null; balanceLoad: 'loading' | 'failed' | 'ready' } {
  const expenseBalances = useCrewStore((s) => s.expenseBalances);
  const [loaded, setLoaded] = useState<{ crewId: string; status: 'ready' | 'failed' } | null>(null);
  const balanceLoad = loaded && loaded.crewId === crewId ? loaded.status : 'loading';
  const balance = balanceLoad === 'ready' ? (expenseBalances.find((b) => b.userId === userId)?.balance ?? 0) : null;

  useEffect(() => {
    if (!after || !crewId) return;
    let cancelled = false;
    useCrewStore
      .getState()
      .loadExpenses(crewId)
      .then(() => !cancelled && setLoaded({ crewId, status: 'ready' }))
      .catch(() => !cancelled && setLoaded({ crewId, status: 'failed' }));
    return () => {
      cancelled = true;
    };
  }, [after, crewId]);

  return { balance, balanceLoad };
}
