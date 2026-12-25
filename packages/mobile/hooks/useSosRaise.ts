import { useCallback, useRef, useState } from 'react';
import { Alert } from 'react-native';
import * as Location from 'expo-location';
import { SOS_CONTROL, type SosCrew } from '@festie/shared/constants';
import { isApiClientError, raiseSos, sosErrorMessage, updateSosLocation, type SosPosition } from '@festie/shared/services';
import { useUIStore } from '@festie/shared/stores';
import { resolveSeedPosition, resolveSosPosition } from './sosPosition';
import { useHaptics } from './useHaptics';

const locationApi = {
  requestPermission: async () => (await Location.requestForegroundPermissionsAsync()).granted,
  getLastKnown: () => Location.getLastKnownPositionAsync(),
  getCurrent: () => Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
};

/**
 * Confirm-gated SOS raise, shared by the Crew tab, the map and Find. The alert goes
 * out at once (owner decision R4-124): only a cached last-known fix that resolves
 * within ~1 s rides along. The permission prompt and the fresh reading then run in
 * the background and follow as a location update, so a slow or denied GPS never
 * delays the alert. SOS is online-only; a failed send is surfaced, never queued.
 */
export function useSosRaise(crewId: string | null, { name, festivalName }: SosCrew = {}) {
  const haptics = useHaptics();
  const [raising, setRaising] = useState(false);
  // The state is a stale closure for two confirms back to back; the ref is not.
  const inFlight = useRef(false);

  // Runs after the SOS is sent. The permission prompt gets a long budget (a first-time
  // user may take a while); a fresh fix that never arrives falls back to the seed.
  const addLocation = useCallback(async (id: string, sent?: SosPosition) => {
    const { showToast } = useUIStore.getState();
    let fix: SosPosition | undefined;
    try {
      fix = await resolveSosPosition(locationApi, { permissionMs: 30000, seedMs: 1000, freshMs: 4000 });
    } catch {
      fix = undefined;
    }
    if (!fix) {
      // A cached fix already went with the alert; only a missing location needs words.
      if (!sent) {
        Alert.alert('SOS sent without your location', 'We could not get a location fix. Your crew was alerted; tell them where you are.');
      }
      return;
    }
    if (fix.capturedAt === sent?.capturedAt) return;
    try {
      await updateSosLocation(id, fix);
      showToast(SOS_CONTROL.locationAddedToast, { kind: 'success' });
    } catch {
      if (!sent) {
        Alert.alert('SOS sent without your location', 'We could not add your location. Your crew was alerted; tell them where you are.');
      }
    }
  }, []);

  const doRaise = useCallback(async () => {
    if (!crewId || inFlight.current) return;
    inFlight.current = true;
    setRaising(true);
    haptics.heavy();
    let seed: SosPosition | undefined;
    try {
      seed = await resolveSeedPosition(locationApi, 1000);
    } catch {
      // No cached fix: the alert still goes out at once.
    }
    try {
      const result = await raiseSos(crewId, seed ? { position: seed } : {});
      // The sos:raised broadcast populates the banner for the whole crew (incl. us).
      const { showToast } = useUIStore.getState();
      if (result === 'active') showToast(SOS_CONTROL.alreadyActiveToast, { kind: 'warning' });
      else showToast('SOS sent. Adding your location…', { kind: 'success' });
      // The refused SOS took its seed with it, so the active one still needs the fix.
      void addLocation(crewId, result === 'active' ? undefined : seed);
    } catch (err) {
      const unconfirmed = isApiClientError(err) && err.isNetworkError;
      Alert.alert(unconfirmed ? 'SOS not confirmed' : 'SOS not sent', sosErrorMessage(err, 'send'));
    } finally {
      inFlight.current = false;
      setRaising(false);
    }
  }, [crewId, haptics, addLocation]);

  // A native system alert on purpose, not a token-styled dialog: the OS owns its focus and screen-reader
  // announcement, scales with system text and contrast settings, and cannot be covered by an app overlay.
  const confirmRaise = useCallback(() => {
    if (!crewId) return;
    Alert.alert(
      SOS_CONTROL.confirmTitle({ name, festivalName }),
      SOS_CONTROL.confirmBody,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: SOS_CONTROL.confirmSend({ name }), style: 'destructive', onPress: () => void doRaise() },
      ],
      { cancelable: true },
    );
  }, [crewId, name, festivalName, doRaise]);

  return { confirmRaise, raising };
}
