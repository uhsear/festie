import { RETRY_LABEL } from '../constants/retryCopy';
import type { FestivalReadiness, SectionReadiness } from '../stores/offlineReadinessStore';
import type { FestivalPhase } from './festivalTime';
import { timeAgo } from './timeAgo';

interface OfflineStep { key: string; label: string; section: SectionReadiness; detail?: string }
type OfflineOverall = 'none' | 'syncing' | 'ready' | 'partial';
interface OfflineSummary {
  overall: OfflineOverall;
  /** Any step ready, the map step included. */
  hasDownloaded: boolean;
  lastSyncedAt: number | null;
  /** Any step failed. Only this makes a partial download a fault; otherwise steps are just not saved yet. */
  hasError: boolean;
  savedCount: number;
  totalCount: number;
  /** Labels of the steps not saved yet. */
  pending: string[];
  /** Festival over or archived, so there is nothing left to offer. A running download stays visible. */
  hidden: boolean;
}

const IDLE: SectionReadiness = { status: 'idle', syncedAt: null };

export function buildOfflineSteps(
  readiness: FestivalReadiness | undefined,
  opts: { hasCrew: boolean; map: SectionReadiness | null; mapDetail?: string },
): OfflineStep[] {
  const sec = (k: keyof FestivalReadiness): SectionReadiness => readiness?.[k] ?? IDLE;
  const steps: OfflineStep[] = [
    { key: 'schedule', label: 'Schedule', section: sec('schedule') },
    { key: 'picks', label: 'My picks', section: sec('picks') },
  ];
  // No crew row without a crew, so a user with no crew can reach "ready".
  if (opts.hasCrew) steps.push({ key: 'crew', label: 'Crew plan', section: sec('crew') });
  steps.push(
    { key: 'weather', label: 'Weather', section: sec('weather') },
    { key: 'art', label: 'Artist art', section: sec('art') },
  );
  if (opts.map) steps.push({ key: 'map', label: 'Offline map', section: opts.map, detail: opts.mapDetail });
  return steps;
}

/** `archived`: a festival can be archived before its last day. */
export function summarizeOffline(steps: OfflineStep[], phase: FestivalPhase | null, archived = false): OfflineSummary {
  const statuses = steps.map((s) => s.section.status);
  const ready = steps.filter((s) => s.section.status === 'ready');
  const hasDownloaded = ready.length > 0;
  const hasError = statuses.includes('error');
  let overall: OfflineOverall;
  if (statuses.includes('syncing')) overall = 'syncing';
  else if (steps.length > 0 && ready.length === steps.length) overall = 'ready';
  else if (!hasDownloaded && !hasError) overall = 'none';
  else overall = 'partial';
  const synced = ready.map((s) => s.section.syncedAt).filter((t): t is number => t != null);
  return {
    overall,
    hasDownloaded,
    lastSyncedAt: synced.length ? Math.max(...synced) : null,
    hasError,
    savedCount: ready.length,
    totalCount: steps.length,
    pending: steps.filter((s) => s.section.status !== 'ready').map((s) => s.label),
    hidden: (phase === 'post' || archived) && overall !== 'syncing',
  };
}

// timeAgo reads Date.now(); shift the stamp so a caller-supplied clock gives the same delta.
function agoFrom(ms: number, nowMs?: number): string {
  return timeAgo(nowMs == null ? ms : ms + (Date.now() - nowMs));
}

const DOWNLOADING_LABEL = 'Downloading for offline…';

/**
 * `hasMap` false: the download saves schedule, picks and crew but no map, so an offer to
 * "download for offline" on an unmapped festival's Map screen would read as a map download.
 */
export function offlineStatusLabel(summary: OfflineSummary, nowMs?: number, hasMap = true): string {
  const offer = hasMap ? 'Download for offline' : 'Save schedule offline';
  switch (summary.overall) {
    case 'syncing': return DOWNLOADING_LABEL;
    case 'ready': {
      const ago = summary.lastSyncedAt == null ? 'just now' : agoFrom(summary.lastSyncedAt, nowMs);
      return `Available offline · saved ${ago}`;
    }
    case 'partial':
      return summary.hasError
        ? 'Offline download incomplete'
        : `${offer} · ${summary.savedCount} of ${summary.totalCount} saved`;
    default: return offer;
  }
}

/** The download cards' header. Their button makes the offer, so this says only what is saved. */
export function offlineCardTitle(summary: OfflineSummary): string {
  if (summary.overall === 'none') return 'Not saved for offline';
  if (summary.overall === 'partial' && !summary.hasError) {
    return `Offline · ${summary.savedCount} of ${summary.totalCount} saved`;
  }
  return offlineStatusLabel(summary);
}

/** Downloading needs signal, so offline the action says so instead of failing every step. */
export function offlineActionLabel(summary: OfflineSummary, offline = false): string {
  if (offline && summary.overall !== 'syncing') return 'Connect to download';
  switch (summary.overall) {
    case 'syncing': return 'Downloading…';
    case 'ready': return 'Update';
    case 'partial': return summary.hasError ? RETRY_LABEL : 'Download';
    default: return 'Download';
  }
}

/**
 * What the web and mobile status chips say, and whether their button works. `blocked`: downloading needs signal.
 * A saved pack wins over offline, because no signal is when "Available offline" matters.
 */
export function offlineChipState(
  summary: OfflineSummary,
  { offline, isDownloading, hasMap }: { offline: boolean; isDownloading: boolean; hasMap: boolean },
): { label: string; busy: boolean; blocked: boolean } {
  const label = offlineStatusLabel(summary, undefined, hasMap);
  if (summary.overall === 'ready') return { label, busy: false, blocked: false };
  if (isDownloading || summary.overall === 'syncing') return { label: DOWNLOADING_LABEL, busy: true, blocked: false };
  if (offline) return { label: offlineActionLabel(summary, true), busy: false, blocked: true };
  const failed = summary.overall === 'partial' && summary.hasError;
  return { label: failed ? `${label} · ${RETRY_LABEL}` : label, busy: false, blocked: false };
}
