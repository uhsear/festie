import { useCallback, useEffect, useState } from 'react';
import { api } from '../services/api';
import { mapErrorToUserMessage } from '../services/errors';
import { ACCOUNT_COPY } from '../constants/accountSettings';
import { timeAgo } from '../utils/timeAgo';

export interface SignedInDevice {
  id: string;
  device: string | null;
  createdAt: string;
  lastAccess: string;
  current: boolean;
}

function sortDevices(list: SignedInDevice[]): SignedInDevice[] {
  return [...list].sort((a, b) => {
    if (a.current !== b.current) return a.current ? -1 : 1;
    return Date.parse(b.lastAccess) - Date.parse(a.lastAccess);
  });
}

export function deviceTitle(d: SignedInDevice): string {
  return d.device ?? ACCOUNT_COPY.unknownDevice;
}

/** "Dec 20, 3:14 PM", with the year when it is not this year; null for an invalid date. */
function sessionStart(iso: string): string | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const year = date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric';
  return date.toLocaleString(undefined, { month: 'short', day: 'numeric', year, hour: 'numeric', minute: '2-digit' });
}

/**
 * The line under a device name. The start time separates devices with the same name and last activity.
 * It is not called a sign-in: a token refresh and a password change also start a new session.
 */
export function deviceSubtitle(d: SignedInDevice): string {
  if (d.current) return ACCOUNT_COPY.thisDevice;
  const ago = timeAgo(Date.parse(d.lastAccess));
  const started = sessionStart(d.createdAt);
  return started ? `Session started ${started}, last active ${ago}` : ACCOUNT_COPY.lastActive(ago);
}

export function useSignedInDevices(enabled = true) {
  const [devices, setDevices] = useState<SignedInDevice[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await api.get<SignedInDevice[]>('/auth/sessions');
      setDevices(sortDevices(list ?? []));
    } catch (err) {
      setError(mapErrorToUserMessage(err, ACCOUNT_COPY.devicesLoadFailed));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (enabled) void reload();
  }, [enabled, reload]);

  const signOut = useCallback(async (id: string) => {
    await api.delete(`/auth/sessions/${encodeURIComponent(id)}`);
    setDevices((prev) => prev.filter((d) => d.id !== id));
  }, []);

  const signOutOthers = useCallback(async () => {
    await api.delete('/auth/sessions');
    setDevices((prev) => prev.filter((d) => d.current));
  }, []);

  return { devices, loading, error, reload, signOut, signOutOthers };
}
