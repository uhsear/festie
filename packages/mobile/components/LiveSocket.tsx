import { useRealtimeSync } from '../hooks/useRealtimeSync';

/**
 * The one owner of the live socket. The root layout mounts it, because the tabs can be open twice: the second copy
 * took the socket along when it closed. It renders nothing, so a socket change does not redraw the shell.
 */
export default function LiveSocket() {
  useRealtimeSync();
  return null;
}
