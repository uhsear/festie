import { CHECKIN_COPY, COPY } from '@festie/shared/constants';
import { endCheckins, runningCheckins } from '@festie/shared/services/checkin';
import { useUIStore } from '@festie/shared/stores';
import { ask } from './ask';

/** The sign-out question. It first looks for running check-in timers (at most 1.5 s); only the person ends one. */
export async function askSignOut(signOut: () => void): Promise<void> {
  const timers = await runningCheckins();
  const { pendingSync, failedSync } = useUIStore.getState();
  const endTimerAndSignOut = async () => {
    const failure = await endCheckins(timers);
    if (failure) ask(CHECKIN_COPY.title, failure);
    else signOut();
  };
  ask(
    COPY.auth.signOut,
    COPY.auth.signOutConfirm(pendingSync + failedSync.length, timers.length > 0),
    [
      { text: 'Cancel', style: 'cancel' },
      ...(timers.length > 0 ? [{ text: COPY.auth.signOutEndTimer, onPress: () => void endTimerAndSignOut() }] : []),
      { text: COPY.auth.signOut, style: 'destructive', onPress: signOut },
    ],
    { cancelable: true },
  );
}
