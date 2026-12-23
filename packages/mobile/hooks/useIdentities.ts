import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { listIdentities } from '@festie/shared/services';
import type { IdentitySummary } from '@festie/shared/types';

/**
 * One copy of the sign-in methods for every section of a screen that reads hasPassword, so setting a
 * password or linking a provider updates them all. Loads each time the screen gets focus, because the
 * other settings screen can change them.
 */
export function useIdentities() {
  const [identities, setIdentities] = useState<IdentitySummary | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const refreshIdentities = useCallback(
    () =>
      listIdentities()
        .then((next) => {
          setIdentities(next);
          setFailed(false);
        }, () => {
          // Sign-in methods and Delete account show a retry; the other sections keep the password flows, which the server checks.
          setFailed(true);
        })
        .finally(() => setLoaded(true)),
    [],
  );
  useFocusEffect(
    useCallback(() => {
      void refreshIdentities();
    }, [refreshIdentities]),
  );
  const identitiesStatus: 'loading' | 'error' | 'ready' = !loaded ? 'loading' : failed ? 'error' : 'ready';
  return { identities, identitiesStatus, refreshIdentities };
}
