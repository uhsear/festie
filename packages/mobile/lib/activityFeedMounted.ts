/**
 * Counts the CrewActivity feeds that are on screen (focused). useRealtimeSync reads it so
 * a crew:activity event reloads the feed only while someone is looking at it; the feed
 * fetches on focus, so events that arrive while it is closed load on the next open.
 * A counter, not a flag, so a crew switch that mounts the new feed before the old one
 * cleans up never reads as closed.
 */
let mounted = 0;

/** Register an open feed. Returns the cleanup that unregisters it. */
export function markActivityFeedMounted(): () => void {
  mounted += 1;
  let done = false;
  return () => {
    if (done) return;
    done = true;
    mounted -= 1;
  };
}

export function isActivityFeedMounted(): boolean {
  return mounted > 0;
}
