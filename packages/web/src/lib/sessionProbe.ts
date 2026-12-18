import { useAuthStore } from '@festie/shared';

let inFlight: Promise<boolean> | null = null;

/** One GET /auth/me at a time: the route guard and the boot probe ask together and share the answer. */
export function probeSession(): Promise<boolean> {
  inFlight ??= useAuthStore
    .getState()
    .checkSession()
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}
