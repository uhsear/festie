// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * The side effects of raising an SOS, shared by POST /crews/:crewId/sos and the
 * missed check-in timer (lib/checkin.ts): one crew_activity row, the active-SOS
 * Redis entry, the `sos:raised` broadcast, the crew:activity feed emit and the
 * best-effort push fan-out. Validation, membership, sanitising and the raise
 * throttle stay in the route, so a missed check-in is never rate-limited.
 */

import { clearSosSeen, markSosActive } from './sos-state.js';
import { appLink } from './notifications/links.js';

/** Round a coordinate to ~4 decimals (~11m) — coarse enough for privacy, precise enough to find someone. */
export function coarse(n: number): number {
  return Math.round(n * 1e4) / 1e4;
}

interface SosPosition {
  lat: number;
  lng: number;
  accuracy?: number;
  capturedAt: string;
}

/** The only position shape an SOS or a check-in timer may keep or send: a coarse fix and nothing else from the input. */
export function coarsePosition({ lat, lng, accuracy, capturedAt }: SosPosition): SosPosition {
  return { lat: coarse(lat), lng: coarse(lng), accuracy, capturedAt };
}

interface SosRaiseInput {
  crewId: string;
  userId: string;
  username: string;
  message?: string;
  /** 'missed-checkin' words the push as a missed timer, not a pressed SOS. */
  kind?: 'sos' | 'missed-checkin';
  /** Already coarsened by the caller. */
  position?: SosPosition;
}

export function createSosRaiser({ stores, redis, emitter, notificationService, log, config }: any) {
  // Members the raiser blocked never learn about the SOS (owner decision 3). A failed
  // lookup returns [] so the rest of the crew still gets every raise, clear and ack.
  async function raiserBlockedIds(crewId: string, raiserId: string): Promise<string[]> {
    try {
      return (await stores.moderation?.blockedIds(raiserId)) ?? [];
    } catch (err: any) {
      log.warn('sos block lookup failed, sending to the whole crew', { error: err?.message, crewId });
      return [];
    }
  }

  async function raise({ crewId, userId, username, message, kind, position }: SosRaiseInput) {
    // Durable side-effect #1: one crew_activity row. Detail = capped message
    // + optional coarse coords (the single intentional durable location datum).
    const detailParts: string[] = [];
    if (message) detailParts.push(message.slice(0, 280));
    if (position) detailParts.push(`@${position.lat},${position.lng}`);
    const detail = detailParts.join(' ') || null;

    let activityId: string | null = null;
    try {
      activityId = (await stores.activity.log({ crewId, userId, type: 'sos_raised', detail })) as string;
    } catch (err: any) {
      // The activity row is the durable record of the SOS — if it fails we
      // still broadcast + push (best-effort), but log loudly.
      log.error('sos activity log failed', { error: err?.message, crewId, userId });
    }

    const raisedAt = new Date().toISOString();
    const payload = {
      _v: 1,
      crewId,
      userId,
      username,
      message,
      position,
      activityId: activityId || '',
      raisedAt,
    };

    // L3: mark this raiser's SOS active (cluster-wide, Redis-backed) so a
    // subsequent /sos/clear is a real clear, clear-spam on an inactive SOS
    // is a no-op/409, and late joiners can read it via GET /:crewId/sos.
    // Best-effort; failure never blocks the raise.
    // A new SOS starts unseen: drop viewers left over from this raiser's last one.
    await clearSosSeen(redis, crewId, userId);
    await markSosActive(redis, crewId, payload);

    // Durable side-effect #2: crew-wide socket broadcast (primary delivery).
    const blockedIds = await raiserBlockedIds(crewId, userId);
    emitter.toCrew(crewId, 'sos:raised', payload, blockedIds);

    // Activity-feed fan-out, only when the row landed. Strictly AFTER the
    // primary broadcast: this is a feed nicety and must never preempt SOS.
    if (activityId) {
      try {
        emitter.crewActivityLogged({ crewId, item: { id: activityId, crewId, userId, type: 'sos_raised', detail }, exceptUserIds: blockedIds });
      } catch {
        // Feed nicety only. The SOS broadcast above is the primary delivery
        // and has already gone out; never fail the raise on a feed emit.
      }
    }

    // Best-effort side-effect #3: push fan-out to the rest of the crew. MUST
    // NOT block or fail the caller — the socket broadcast + activity row are
    // the primary delivery; push is the offline-reach layer.
    if (notificationService?.send) {
      fanoutSosPush({ crewId, raiserId: userId, username, message, kind, position }).catch((err: any) =>
        log.warn('sos push fan-out failed', { error: err?.message, crewId }),
      );
    }

    log.info('crew:sos-raised', { crewId, userId, hasPosition: Boolean(position) });
    return { activityId, raisedAt };
  }

  /**
   * Per-member push fan-out for an SOS. Small N (a crew, not a festival), so a
   * per-user send is fine and avoids the festival-wide sendToOfflineUsers path.
   * 'crew_sos' is safety-critical (bypasses DND + per-type opt-out in send()).
   */
  async function fanoutSosPush({ crewId, raiserId, username, message, kind, position }: any) {
    const members = await stores.crews.getMembers(crewId);
    const recipients = members.filter((m: any) => m.userId && m.userId !== raiserId);
    const missed = kind === 'missed-checkin';
    const data: Record<string, any> = {
      crewId,
      userId: raiserId,
      deepLink: appLink(config, `/crew?sos=${encodeURIComponent(raiserId)}&crew=${encodeURIComponent(crewId)}`),
    };
    if (position) {
      data.lat = String(position.lat);
      data.lng = String(position.lng);
    }
    await Promise.allSettled(
      recipients.map((m: any) =>
        notificationService.send({
          userId: m.userId,
          actorId: raiserId,
          type: 'crew_sos',
          title: missed ? `${username} missed their check-in` : `${username} raised an SOS`,
          body: missed
            ? position ? 'Open to see their last location.' : 'Open to see where they are.'
            : message || (position ? 'Open for directions to their last location.' : 'Open to see their SOS.'),
          data,
          threadId: `sos-${crewId}`,
        }),
      ),
    );
  }

  return { raise, raiserBlockedIds };
}
