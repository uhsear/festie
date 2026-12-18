// Storage keys of the offline queue. No imports on purpose: the mobile bootstrap reads them before any store module loads.
export const OFFLINE_QUEUE_KEY = 'festie-offline-queue';
export const OFFLINE_FAILED_KEY = 'festie-offline-failed';
/** Unreadable stored queue is copied here before the next write replaces it. */
export const OFFLINE_QUEUE_CORRUPT_KEY = 'festie-offline-queue-corrupt';
