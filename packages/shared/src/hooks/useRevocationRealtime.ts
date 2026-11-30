// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * useRevocationRealtime — the client half of the server's authorization
 * revocation events.
 *
 * The server emits `session:revoked` from routes/auth.ts, and both
 * `crew:access-revoked` and `crew:member-kicked` from routes/crew-members.ts
 * and routes/admin-bulk.ts, and `crew:deleted` from routes/crews.ts. It also
 * handles `festival:deleted` (lib/emitter.ts) and `festival:access-revoked`
 * (lib/presence.ts). Without these listeners a kicked member keeps a
 * phantom crew on screen and a revoked session keeps looking live until a
 * manual refresh — it reads as a security failure.
 *
 * It does NOT own a socket: the caller passes the single shared one (web's
 * useSocket, mobile's useRealtimeSync). It is deliberately NOT gated behind the
 * crew-realtime feature flags — revocation must apply on every surface.
 *
 * `onSessionRevoked` is the platform navigation escape hatch (web: navigate to
 * /login, mobile: router.replace('/(auth)/login')). All state teardown lives in
 * @festie/shared so web and mobile stay in parity.
 */

import { useEffect, useRef } from 'react';
import type { Socket } from '../services/socket';
import {
  applyCrewAccessRevoked,
  applyCrewDeleted,
  applyCrewMemberKicked,
  applyFestivalAccessRevoked,
  applyFestivalDeleted,
  applySessionRevoked,
} from '../realtime/revocationHandlers';
import { crewNoticeText, festivalNoticeText } from '../utils/crewActivity';

export interface UseRevocationRealtimeOptions {
  /** The shared socket. Null while disconnected — the hook then does nothing. */
  socket: Socket | null;
  /** Platform navigation to the auth surface, run after local state is purged. */
  onSessionRevoked?: () => void;
  /** Shows a notice when I was removed from a crew, the crew was deleted, or the open festival was deleted. */
  onCrewNotice?: (notice: { title: string; message: string }) => void;
}

export function useRevocationRealtime({ socket, onSessionRevoked, onCrewNotice }: UseRevocationRealtimeOptions): void {
  // Held in a ref so an inline callback from the caller does not re-register
  // listeners on every render.
  const onSessionRevokedRef = useRef(onSessionRevoked);
  onSessionRevokedRef.current = onSessionRevoked;
  const onCrewNoticeRef = useRef(onCrewNotice);
  onCrewNoticeRef.current = onCrewNotice;

  useEffect(() => {
    if (!socket) return;

    const handleSessionRevoked = () => {
      // logout() swallows its own network failure, but a rejection here would
      // become an unhandled rejection — the navigation already ran in `finally`.
      void applySessionRevoked(() => onSessionRevokedRef.current?.()).catch(() => {});
    };

    const handleCrewAccessRevoked = (data: { crewId: string }) => {
      applyCrewAccessRevoked(data?.crewId);
    };

    const handleCrewMemberKicked = (data: { crewId: string; userId: string }) => {
      const result = applyCrewMemberKicked(data?.crewId, data?.userId);
      if (result) onCrewNoticeRef.current?.(crewNoticeText('removed', result.crewName));
    };

    const handleCrewDeleted = (data: { crewId: string; deletedBy?: string }) => {
      const result = applyCrewDeleted(data?.crewId, data?.deletedBy);
      if (result) onCrewNoticeRef.current?.(crewNoticeText('deleted', result.crewName));
    };

    const handleFestivalDeleted = (data: { id: string }) => {
      const result = applyFestivalDeleted(data?.id);
      if (result) {
        onCrewNoticeRef.current?.(festivalNoticeText('deleted', result.festivalName));
      }
    };

    const handleFestivalAccessRevoked = (data: { festivalId: string; profileId?: string }) => {
      // A festival delete sends this without a profileId, just before `festival:deleted`.
      // Clearing the profile here would make web drop its socket and miss that event,
      // so only a profile removal (payload carries profileId) is handled.
      if (!data?.profileId) return;
      if (applyFestivalAccessRevoked(data.festivalId)) {
        onCrewNoticeRef.current?.(festivalNoticeText('access-revoked', null));
      }
    };

    socket.on('session:revoked', handleSessionRevoked);
    socket.on('crew:access-revoked', handleCrewAccessRevoked);
    socket.on('crew:member-kicked', handleCrewMemberKicked);
    socket.on('crew:deleted', handleCrewDeleted);
    socket.on('festival:deleted', handleFestivalDeleted);
    socket.on('festival:access-revoked', handleFestivalAccessRevoked);

    return () => {
      socket.off('session:revoked', handleSessionRevoked);
      socket.off('crew:access-revoked', handleCrewAccessRevoked);
      socket.off('crew:member-kicked', handleCrewMemberKicked);
      socket.off('crew:deleted', handleCrewDeleted);
      socket.off('festival:deleted', handleFestivalDeleted);
      socket.off('festival:access-revoked', handleFestivalAccessRevoked);
    };
  }, [socket]);
}
