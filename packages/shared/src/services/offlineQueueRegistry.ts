import type { DrainResult } from './offlineQueue';

export interface OfflineQueueBridge {
  queueMutation: (args: unknown) => Promise<unknown>;
  /** Resolves with what the drain found when the queue reports it, so Sync now can say why nothing left. */
  processQueue: () => Promise<DrainResult | void>;
}

let bridge: OfflineQueueBridge | null = null;

/** The web app registers its IndexedDB-backed queue here; native never does. */
export function registerOfflineQueue(next: OfflineQueueBridge): () => void {
  bridge = next;
  return () => {
    if (bridge === next) bridge = null;
  };
}

export function getOfflineQueue(): OfflineQueueBridge | null {
  return bridge;
}
