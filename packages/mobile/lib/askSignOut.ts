import { CHECKIN_COPY, COPY } from '@festie/shared/constants';
import { endCheckins, runningCheckins } from '@festie/shared/services/checkin';
import { useUIStore } from '@festie/shared/stores';
import { ask } from './ask';

/**
 * The sign-out question. It first looks for running check-in timers (at most 1.5 s); only the person ends one.
 * `setBusy` holds the Sign out row while the server is asked, so a second tap opens no second question.
 */
export async function askSignOut(signOut: () => void, setBusy: (busy: boolean) => void): Promise<void> {
  setBusy(true);
  const { crewIds, timer } = await runningCheckins();
  setBusy(false);
  const { pendingSync, failedSync } = useUIStore.getState();
  const endTimerAndSignOut = async () => {
    setBusy(true);
    const failure = await endCheckins(crewIds);
    if (failure) ask(CHECKIN_COPY.title, failure);
    else signOut();
    setBusy(false);
  };
  ask(
    COPY.auth.signOut,
    COPY.auth.signOutConfirm(pendingSync + failedSync.length, timer),
    [
      { text: 'Cancel', style: 'cancel' },
      ...(crewIds.length > 0 ? [{ text: COPY.auth.signOutEndTimer, onPress: () => void endTimerAndSignOut() }] : []),
      { text: COPY.auth.signOut, style: 'destructive', onPress: signOut },
    ],
    { cancelable: true },
  );
}
