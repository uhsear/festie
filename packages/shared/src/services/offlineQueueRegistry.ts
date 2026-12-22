import type { DrainResult } from './offlineQueue';

/** The fields of a queued write that decide whether to drop it. Both platform queues store them. */
export interface PendingEntry {
  clientId: string;
  createdAt: number;
  url?: string;
  body?: unknown;
}

export interface OfflineQueueBridge {
  /** Resolves with null when the write was not queued. */
  queueMutation: (args: unknown) => Promise<unknown>;
  /** Resolves with what the drain found when the queue reports it, so Sync now can say why nothing left. */
  processQueue: () => Promise<DrainResult | void>;
  /** Drop every pending entry that matches. Resolves with the clientIds it dropped. */
  discard: (matches: (entry: PendingEntry) => boolean) => Promise<string[]>;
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
