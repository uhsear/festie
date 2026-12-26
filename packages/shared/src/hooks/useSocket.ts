import { useEffect, useRef, useState } from 'react';
import type { Socket } from '../services/socket';
import { useAuthStore } from '../stores/authStore';
import { useUIStore } from '../stores/uiStore';
import { useFestivalStore } from '../stores/festivalStore';
import { useFestivalDataStore } from '../stores/festivalDataStore';

interface UseSocketReturn {
  socket: Socket | null;
}

export function useSocket(festivalId?: string): UseSocketReturn {
  const socketRef = useRef<Socket | null>(null);
  // Published as state so consumers re-render and re-attach listeners once the
  // effect creates the socket; a ref read at render time stays null for them.
  const [liveSocket, setLiveSocket] = useState<Socket | null>(null);
  // Invariant: joinedFestivalIdRef.current holds the festivalId that the
  // currently-live socket emitted `join:festival` for. Updated
  // synchronously at the top of each effect run and read in the cleanup.
  // Using a ref (rather than a closure-captured local) keeps the leave/
  // join sides in lockstep even under rapid festivalId switches
  // (A -> B -> C), so we never emit `leave:festival` against a socket
  // that has since joined C.
  const joinedFestivalIdRef = useRef<string | null>(null);
  const userToken = useAuthStore((state) => state.userToken);
  const cookieRenewals = useAuthStore((state) => state.cookieRenewals);
  const setConnected = useUIStore((state) => state.setConnected);
  const currentFestivalId = useFestivalStore((state) => state.currentFestivalId);
  // A signed-in person connects once their profile exists, or once the festival has loaded without one: the
  // server then keeps the socket in their own user room, where a profile made on another device is announced.
  const profileKnown = useFestivalDataStore(
    (state) => state.currentProfile != null || (!!state._cachedFestivalId && state._cachedFestivalId === (festivalId || currentFestivalId)),
  );
  // The id, not the user object: checkSession/profile edits replace `user` and would recreate the socket.
  // A new id needs a new socket: the server closed the guest's, and on web nothing else here changes at sign-in.
  const userId = useAuthStore((state) => state.user?.id);
  const canJoin = useAuthStore((state) => !state.user) || profileKnown;

  useEffect(() => {
    const joinedFestivalId = canJoin ? festivalId || currentFestivalId : undefined;
    // A socket that never emits join:festival is dropped by the server after 5 s
    // (socket:auth-timeout), so do not connect until there is a room to join.
    if (!joinedFestivalId) {
      joinedFestivalIdRef.current = null;
      setConnected(false);
      return;
    }
    // Sync the ref BEFORE wiring handlers so handleConnect reads the
    // right id and cleanup can leave the right room.
    joinedFestivalIdRef.current = joinedFestivalId;

    // The socket client (socket.io) loads on demand, so it stays off first paint. An effect that
    // is cleaned up before the import resolves never creates a socket.
    let cancelled = false;
    let teardown: (() => void) | undefined;

    void import('../services/socket')
      .then(({ createSocket, createAuthErrorHandler }) => {
        if (cancelled) return;
        const socket = createSocket(userToken || undefined, undefined, createAuthErrorHandler(() => socketRef.current, useAuthStore.getState));

        // Refused without a festival profile: join again on this socket when one appears. Compared by id, because
        // an offline join shows a placeholder first, which the server does not know yet.
        let refused = false;
        const ownProfileId = () => useFestivalDataStore.getState().currentProfile?.id;
        const joinFestivalRoom = () => {
          const joinId = joinedFestivalIdRef.current;
          if (!joinId) return;
          const profileAtJoin = ownProfileId();
          refused = false;
          socket.emit('join:festival', joinId, { _v: 1, presenceDelta: true }, (res?: { code?: string }) => {
            refused = res?.code === 'NOT_A_MEMBER';
            retryJoin(ownProfileId(), profileAtJoin);
          });
        };
        const retryJoin = (id: string | undefined, previousId: string | undefined) => {
          if (refused && id && id !== previousId && socket.connected) joinFestivalRoom();
        };
        const unsubscribeProfile = useFestivalDataStore.subscribe((state, prev) =>
          retryJoin(state.currentProfile?.id, prev.currentProfile?.id),
        );

        // A removed person's socket stays open outside the festival room, as after a refused join.
        const handleAccessRevoked = (data: { festivalId: string }) => {
          if (data?.festivalId === joinedFestivalIdRef.current) refused = true;
        };

        const handleConnect = () => {
          setConnected(true);
          joinFestivalRoom();
        };

        const stopReviveWait = () => {
          window.removeEventListener('online', reviveOnce);
          document.removeEventListener('visibilitychange', reviveOnce);
        };
        const reviveOnce = (event: Event) => {
          if (event.type === 'visibilitychange' && document.visibilityState !== 'visible') return;
          // The server always refuses a signed-out guest.
          if (!useAuthStore.getState().user) return;
          stopReviveWait();
          socket.connect();
        };

        const handleDisconnect = (reason: string) => {
          setConnected(false);
          // socket.io never retries after the server ends the socket (a refused join, a password
          // change), so the next online or visible event makes one attempt.
          if (reason === 'io server disconnect') {
            window.addEventListener('online', reviveOnce);
            document.addEventListener('visibilitychange', reviveOnce);
          }
        };

        const handleError = (error: unknown) => {
          console.error('Socket error:', error);
        };

        socket.on('connect', handleConnect);
        socket.on('disconnect', handleDisconnect);
        socket.on('error', handleError);
        socket.on('festival:access-revoked', handleAccessRevoked);

        socketRef.current = socket;
        setLiveSocket(socket);

        teardown = () => {
          stopReviveWait();
          unsubscribeProfile();
          // Leave the festival room before tearing down so the server stops
          // broadcasting picks to a room we no longer care about. Read the
          // ref rather than the closure-captured local to respect the
          // invariant documented above.
          const toLeave = joinedFestivalIdRef.current;
          if (toLeave && socket.connected) {
            socket.emit('leave:festival');
          }
          socket.off('connect', handleConnect);
          socket.off('disconnect', handleDisconnect);
          socket.off('error', handleError);
          socket.off('festival:access-revoked', handleAccessRevoked);
          socket.disconnect();
          socketRef.current = null;
          setLiveSocket(null);
          // The disconnect handler is already off, so clear the flag here or it stays true.
          setConnected(false);
        };
      })
      .catch((error: unknown) => {
        console.error('Socket module failed to load:', error);
      });

    return () => {
      cancelled = true;
      teardown?.();
    };
  }, [userId, userToken, cookieRenewals, festivalId, currentFestivalId, canJoin, setConnected]);

  return {
    socket: liveSocket,
  };
}
