import { useEffect, useState } from 'react';
import { discordAvailable } from '../lib/nativeProviders';

/** False until the device is known to have secure random numbers, which Discord sign-in needs. */
export function useDiscordAvailable(): boolean {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    let live = true;
    void discordAvailable().then((v) => live && setOk(v), (err) => console.warn('discord: secure random check failed', err));
    return () => {
      live = false;
    };
  }, []);
  return ok;
}
