/**
 * Decisions for the Map screen's own foreground GPS watch.
 * It runs only while the map is on screen with the app in the foreground, and only after the user asked
 * for a fix (Find me, Nearest, a pursue target). Live share owns its own watch (LiveSharePublisher) and the
 * background share task owns the OS task, so neither depends on this one. SOS, Now & Next and check-in read
 * last-known fixes and never hold a watch.
 */
export type MapAppState = string | null | undefined;

/** True when the watch may exist right now: map focused and app in the foreground. */
export function canAttachWatch({ focused, appState }: { focused: boolean; appState: MapAppState }): boolean {
  return focused && appState === 'active';
}

/** True when an automatic resume (map focus, app returns) should start the watch. */
export function shouldResume({
  focused,
  appState,
  wantsLocation,
}: {
  focused: boolean;
  appState: MapAppState;
  wantsLocation: boolean;
}): boolean {
  return canAttachWatch({ focused, appState }) && wantsLocation;
}

/** What an app-state change does to the watch. 'inactive' (iOS permission prompt, control centre) keeps it. */
export function appStateAction(next: MapAppState): 'stop' | 'resume' | 'keep' {
  if (next === 'background') return 'stop';
  return next === 'active' ? 'resume' : 'keep';
}

interface PermissionApi {
  get: () => Promise<{ status: string; canAskAgain: boolean }>;
  request: () => Promise<{ status: string; canAskAgain: boolean }>;
}

/** An automatic resume only reads the permission; the OS prompt is for a user tap. */
export function foregroundPermission(auto: boolean, api: PermissionApi) {
  return auto ? api.get() : api.request();
}
