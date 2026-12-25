/**
 * sosSpot.ts: where the caller of an SOS is now. The one rule for the mark, the card and Guide me, on phone and web.
 * Import it by its own path; it is not in the barrel, so the start of the web app never loads it.
 */
import type { PeerLocation, SosEntry } from '../types/domain';

const isPoint = (p: { lat: number; lng: number } | undefined): boolean => !!p && Number.isFinite(p.lat) && Number.isFinite(p.lng);

/**
 * The live position of the caller, when they share one and it is at least as new as the position of the call. Null: the
 * call stands where it was sent from, or nowhere.
 */
export function liveCaller(call: SosEntry, peers: readonly PeerLocation[], nowMs: number): PeerLocation | null {
  const live = peers.find((p) => p.userId === call.userId);
  if (!live || !isPoint(live) || Date.parse(live.expiresAt ?? '') <= nowMs) return null;
  const sentLater = isPoint(call.position) && Date.parse(call.position!.capturedAt ?? '') > Date.parse(live.capturedAt);
  return sentLater ? null : live;
}
