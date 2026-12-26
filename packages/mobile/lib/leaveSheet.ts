/**
 * A screen must never open above an open form sheet. The router puts a tab link there as a second copy of the
 * tabs, and iOS then shows it as a page sheet: too high, with the bars out of place, until the app restarts.
 * So the sheet closes first, and only then the next screen opens. An SOS does not wait.
 */
import type { Href, ImperativeRouter } from 'expo-router';
import { useArtistSheetStore } from '@festie/shared/stores/artistSheetStore';

/** The first segment of each route that app/_layout.tsx presents as a form sheet. */
export const SHEET_ROUTES = ['set', 'meeting-point-new'];

/** The first segment of each organizer and settings route. A form there can hold unsaved text. */
const EDIT_ROUTES = ['admin', 'manage', 'settings'];

/** Goes on after this time when the system does not report the end of the slide. */
export const CLOSE_MAX_MS = 700;

interface NavState {
  key?: string;
  index?: number;
  routes: { key?: string; name: string; state?: NavState }[];
}
interface Navigation {
  isReady: () => boolean;
  getRootState: () => NavState | undefined;
  dispatch: (action: { type: string; payload: object; source?: string; target?: string }) => void;
}

let navigation: Navigation | null = null;
let next: (() => void) | null = null;
let guard: ReturnType<typeof setTimeout> | undefined;
let sosOpened = false;

/** The root layout gives its navigation here, because taps on a notification or a link come from outside the sheet. */
export function bindNavigation(ref: Navigation): void {
  navigation = ref;
}

/** Closes the sheet on top, if there is one. A sheet from a cold link has nothing under it: it is a full screen and stays. */
function closeSheet(): boolean {
  let state = navigation?.isReady() ? navigation.getRootState() : undefined;
  while (state) {
    const index: number = state.index ?? 0;
    const top = state.routes[index];
    if (top && SHEET_ROUTES.includes(top.name.split('/')[0]!)) {
      if (index === 0) return false;
      // Names the sheet, so that a sheet which a swipe has just closed does not take the screen under it along.
      navigation!.dispatch({ type: 'POP', payload: { count: 1 }, source: top.key, target: state.key });
      return true;
    }
    state = top?.state;
  }
  return false;
}

/** The artist sheet is no screen: left open, it moves from the closed set to the root and covers the next screen. */
const closeArtist = () => useArtistSheetStore.getState().close();

/** Forgets the screen that waits for the sheet, for example after a sign-out. */
export function forgetNext(): void {
  clearTimeout(guard);
  next = null;
  sosOpened = false;
}

function goOn(): void {
  const go = next;
  forgetNext();
  go?.();
}

/** The root stack reports the end of each native transition here. After an SOS only the time counts. */
export function transitionFinished(): void {
  if (!sosOpened) goOn();
}

/**
 * Runs `go` at once, or after the open sheet has closed. While it closes, the last call wins, so a double tap
 * opens one screen. While it closes for an SOS, a call does nothing: it would replace the SOS.
 */
export function leaveSheet(go: () => void): void {
  if (sosOpened) return;
  closeArtist();
  if (next) {
    next = go;
    return;
  }
  if (!closeSheet()) {
    go();
    return;
  }
  next = go;
  guard = setTimeout(goOn, CLOSE_MAX_MS);
}

/** Whether tabs are open, and whether an edit screen stands above them. `skip` leaves out that many screens from the top. */
function openScreens(skip = 0): { tabs: boolean; edit: boolean } {
  let state = navigation?.isReady() ? navigation.getRootState() : undefined;
  // The router wraps the stack of the app in one route of its own.
  while (state?.routes[0]?.name === '__root') state = state.routes[0].state;
  const names = state?.routes.slice(0, (state.index ?? 0) + 1 - skip).map((route) => route.name) ?? [];
  const tabs = names.lastIndexOf('(tabs)');
  return { tabs: tabs !== -1, edit: names.slice(tabs + 1).some((name) => EDIT_ROUTES.includes(name.split('/')[0]!)) };
}

/**
 * Opens a screen from a tap outside the screens, such as a notification. A push of a tab from the Grid makes a second
 * copy of the tabs, so a tab goes back to the open one. Above an edit screen it is a push, because going back drops the edit.
 */
export function openScreen(router: Pick<ImperativeRouter, 'push' | 'dismissTo'>, href: Href): void {
  const path = typeof href === 'string' ? href : href.pathname;
  const { tabs, edit } = openScreens();
  if (path.startsWith('/(tabs)') && tabs && !edit) router.dismissTo(href);
  else router.push(href);
}

/** Sends a link screen to a tab: back to the open tabs, or in its own place above an edit screen, which going back would drop. */
export function leaveLink(router: Pick<ImperativeRouter, 'replace' | 'dismissTo'>, href: Href): void {
  // The link screen itself is on top. A settings link that names no page is one too.
  if (openScreens(1).edit) router.replace(href);
  else router.dismissTo(href);
}

/** Opens the screen of an SOS in the same step as the sheet closes, in place of any screen that waits. */
export function openSos(router: Pick<ImperativeRouter, 'push' | 'dismissTo'>, href: Href): void {
  closeArtist();
  const closing = closeSheet() || next !== null || sosOpened;
  forgetNext();
  if (closing) {
    sosOpened = true;
    guard = setTimeout(goOn, CLOSE_MAX_MS);
  }
  openScreen(router, href);
}
