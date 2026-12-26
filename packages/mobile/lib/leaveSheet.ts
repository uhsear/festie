/**
 * A screen must never open above an open form sheet. The router puts a tab link there as a second copy of the
 * tabs, and iOS then shows it as a page sheet: too high, with the bars out of place, until the app restarts.
 * So the sheet closes first, and only then the next screen opens.
 */

/** The first segment of each route that app/_layout.tsx presents as a form sheet. */
export const SHEET_ROUTES = ['set', 'meeting-point-new'];

/** Goes on after this time when the system does not report the end of the slide. */
export const CLOSE_MAX_MS = 700;

interface SheetRouter {
  canDismiss: () => boolean;
  dismiss: () => void;
}

let openSheet: SheetRouter | null = null;
let next: (() => void) | null = null;
let guard: ReturnType<typeof setTimeout> | undefined;

/** The root layout reports each focused route, because taps on a notification or a link come from outside the sheet. */
export function noteRoute(segment: string | undefined, router: SheetRouter): void {
  openSheet = segment !== undefined && SHEET_ROUTES.includes(segment) ? router : null;
}

/** The root stack reports the end of each native transition here. */
export function transitionFinished(): void {
  clearTimeout(guard);
  const go = next;
  next = null;
  go?.();
}

/**
 * Runs `go` at once, or after the open sheet has closed. While it closes, the last call wins, so a double tap
 * opens one screen. A sheet from a cold link has nothing under it: it is a full screen and stays.
 */
export function leaveSheet(go: () => void): void {
  if (next) {
    next = go;
    return;
  }
  if (!openSheet?.canDismiss()) {
    go();
    return;
  }
  next = go;
  openSheet.dismiss();
  guard = setTimeout(transitionFinished, CLOSE_MAX_MS);
}
