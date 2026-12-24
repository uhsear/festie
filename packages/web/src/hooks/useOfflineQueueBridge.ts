import { createContext, useContext, useEffect, useMemo } from 'react';
import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import { api, registerOfflineQueue, type OfflineQueueBridge } from '@festie/shared/services';
import { useAuthStore } from '@festie/shared/stores/authStore';
import { rememberKey } from '@festie/shared/utils/inFlightRows';
import { useOfflineQueue, type SentWrite } from './useOfflineQueue';

const CREW_LIST_KEYS: Record<string, string[]> = {
  expenses: ['expenses', 'expense-balances', 'settlement-plan'],
  polls: ['polls'],
  'meeting-points': ['meeting-points'],
};

/** Query keys of the crew lists a replayed write to `url` changed ([] for other URLs). */
export function queryKeysForSentUrl(url: string): QueryKey[] {
  const m = /\/crews\/([^/?]+)\/([^/?]+)/.exec(url);
  if (!m) return [];
  return (CREW_LIST_KEYS[m[2]!] ?? []).map((key) => [key, m[1]!]);
}

/** Null until `useOfflineQueueBridge` is mounted above the consumer. */
export const OfflineQueueContext = createContext<OfflineQueueBridge | null>(null);

export function useOfflineQueueContext(): OfflineQueueBridge | null {
  return useContext(OfflineQueueContext);
}

/**
 * Builds the offline-queue bridge: registers it for `api` and returns it for
 * `OfflineQueueContext.Provider`, so components can queue and drain offline mutations.
 * Also auto-drains the queue on `online` events, and on mount or later once a user is signed in.
 */
export function useOfflineQueueBridge(): OfflineQueueBridge {
  const { queueMutation, processQueue, discard, rewrite } = useOfflineQueue();
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.user?.id);

  const bridge = useMemo(() => {
    // Adapter: api.* helpers take (path, body) not (path, {method, body}).
    const adapter = async (
      url: string,
      init: { method?: string; body?: unknown; idempotencyKey?: string } = {},
    ) => {
      const m = (init.method || 'POST').toUpperCase();
      // A replay is never re-queued by the api layer: a network failure comes back
      // here, so the entry keeps its clientId and Idempotency-Key.
      const opts = {
        _bypassOfflineQueue: true,
        ...(init.idempotencyKey ? { headers: { 'Idempotency-Key': init.idempotencyKey } } : {}),
      };
      if (m === 'GET')    return api.get(url, opts);
      if (m === 'PUT')    return api.put(url, init.body, opts);
      if (m === 'PATCH')  return api.patch(url, init.body, opts);
      if (m === 'DELETE') return api.delete(url, opts);
      return api.post(url, init.body, opts);
    };
    return {
      queueMutation: queueMutation as (args: unknown) => Promise<unknown>,
      discard,
      rewrite,
      // Clear "Not sent yet" rows once per drain, not once per write: N queued expenses
      // would otherwise start up to 3N refetches. The finally keeps a failed drain honest.
      processQueue: async () => {
        const sentKeys = new Map<string, QueryKey>();
        const onSent = ({ url, created }: SentWrite) => {
          // The refetch below covers this row, so its socket echo has nothing to add.
          if (created) rememberKey(created.id, created.clientId);
          for (const queryKey of queryKeysForSentUrl(url)) sentKeys.set(JSON.stringify(queryKey), queryKey);
        };
        try {
          return await processQueue(adapter, undefined, onSent);
        } finally {
          for (const queryKey of sentKeys.values()) void queryClient.invalidateQueries({ queryKey });
        }
      },
    };
  }, [queueMutation, processQueue, discard, rewrite, queryClient]);

  useEffect(() => {
    const unregister = registerOfflineQueue(bridge);
    const onOnline = () => { bridge.processQueue().catch(() => {}); };
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('online', onOnline);
      unregister();
    };
  }, [bridge]);

  // Drain when we boot online with queued items, and when the owner of a queue that an expired session left signs
  // back in: the root route does not remount after /login.
  useEffect(() => {
    if (userId && navigator.onLine) bridge.processQueue().catch(() => {});
  }, [bridge, userId]);

  return bridge;
}
