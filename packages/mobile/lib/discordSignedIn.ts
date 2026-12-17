import { ACCOUNT_REACTIVATED_MESSAGE, useUIStore } from '@festie/shared/stores';
import { getPendingInvite } from './pendingInvite';
import { setReturnTo } from './returnTo';

/**
 * What every finished sign-in does, whichever path (button, festie:// route, /discord/signin) won the race:
 * toast a reactivated account, and send a guest who arrived through an invite link to that join.
 * Returns true when it navigated to the invite.
 */
export function afterSignedIn(reactivated: boolean, replace: (href: string) => void): boolean {
  if (reactivated) useUIStore.getState().showToast(ACCOUNT_REACTIVATED_MESSAGE, { kind: 'success' });
  const invite = getPendingInvite();
  if (!invite) return false;
  setReturnTo(null);
  replace(`/join/${invite}`);
  return true;
}
