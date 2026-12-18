/**
 * Whether the Map screen's own foreground GPS watch should run right now.
 * It runs only while the map is on screen with the app in the foreground, and only after the user asked
 * for a fix (Find me, Nearest, a pursue target). Live share owns its own watch (LiveSharePublisher) and the
 * background share task owns the OS task, so neither depends on this one. SOS, Now & Next and check-in read
 * last-known fixes and never hold a watch.
 */
export function mapGpsWanted({
  focused,
  appActive,
  wantsLocation,
}: {
  focused: boolean;
  appActive: boolean;
  wantsLocation: boolean;
}): boolean {
  return focused && appActive && wantsLocation;
}
