import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform } from 'react-native';
import * as Location from 'expo-location';
import { useFocusEffect } from 'expo-router';
import { useFestivalModeStore } from '@festie/shared/stores';
import { RECENT_FIX_MS, type Coord, type GeoState } from '@festie/shared/utils';
import { headingFromReading, needsCalibration } from '../lib/compass';
import { appStateAction, canAttachWatch, foregroundPermission, shouldResume } from '../lib/mapGps';

/** With no fix this long after the start, say that the signal is weak. The watch stays, so a late fix still counts. */
const NO_FIX_TIMEOUT_MS = 15_000;
/** A phone that lies still sends no new fix. After this long the watch starts again and sends one. */
const OLD_FIX_MS = 120_000;
const PRECISE: Location.LocationOptions = { accuracy: Location.Accuracy.High, distanceInterval: 3, timeInterval: 4000 };
const AT_REST: Location.LocationOptions = { accuracy: Location.Accuracy.Balanced, distanceInterval: 10, timeInterval: 10_000 };
/** Turning less than this does not move the nose of your own dot. */
const TURN_DEG = 6;

export type MapFix = Coord & { accuracyM: number | null; atMs: number };

export interface MapLocation {
  fix: MapFix | null;
  geoState: GeoState;
  /** Asks for the permission when it must, and starts, or starts again after a refusal or a weak signal. */
  locate: () => void;
  /** Turns the phone's location on where the system has a dialog for it, else opens the settings of the app. */
  openSettings: () => void;
}

interface MapLocationOptions {
  /** Starts by itself when the person allowed it before. It never shows the system's question. */
  auto: boolean;
  /** The hungry way: only while a card is open or the person asked. */
  precise: boolean;
}

/**
 * The map's own position. It runs only while the screen is focused with the app in front; the live share has its own
 * watch. The system's question comes from `locate` alone, so opening the map never asks.
 */
export function useMapLocation({ auto, precise }: MapLocationOptions): MapLocation {
  const [fix, setFix] = useState<MapFix | null>(null);
  const [geoState, setGeoState] = useState<GeoState>('idle');
  const [servicesOff, setServicesOff] = useState(false);
  const lowPower = useFestivalModeStore((s) => s.lowPowerMode);
  const options = precise && !lowPower ? PRECISE : AT_REST;

  const watch = useRef<Location.LocationSubscription | null>(null);
  const noFixTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** The question or the start is in flight, so a second tap cannot start (and leak) a second watch. */
  const starting = useRef(false);
  const focused = useRef(false);
  /** The person asked in this visit and was not refused, so the watch comes back with the screen. */
  const asked = useRef(false);
  const latest = useRef({ auto, options });
  useEffect(() => {
    latest.current = { auto, options };
  }, [auto, options]);

  const take = useCallback((pos: Location.LocationObject) => {
    const { latitude, longitude, accuracy } = pos.coords;
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;
    const next = { latitude, longitude, accuracyM: accuracy, atMs: pos.timestamp };
    // The system's last known fix can arrive after the first one of the watch.
    setFix((held) => (held && held.atMs > next.atMs ? held : next));
    setGeoState('on');
  }, []);

  /** Without the watch nothing is being found: a refusal stays, all else is idle. */
  const rest = useCallback(() => setGeoState((g) => (g === 'denied' ? g : 'idle')), []);
  /** Weak signal is not a refusal, and it never takes a fix away that is there. */
  const weak = useCallback(() => setGeoState((g) => (g === 'on' ? g : 'unavailable')), []);
  const drop = useCallback(() => {
    clearTimeout(noFixTimer.current);
    watch.current?.remove();
    watch.current = null;
  }, []);

  const start = useCallback(async (mayAsk: boolean) => {
    if (watch.current || starting.current) return;
    starting.current = true;
    const live = () => canAttachWatch({ focused: focused.current, appState: AppState.currentState });
    if (mayAsk) setGeoState((g) => (g === 'on' ? g : 'locating'));
    try {
      const { status } = await foregroundPermission(!mayAsk, {
        get: Location.getForegroundPermissionsAsync,
        request: Location.requestForegroundPermissionsAsync,
      });
      if (status !== 'granted') {
        if (!mayAsk) return;
        asked.current = false;
        setServicesOff(false);
        setGeoState('denied');
        return;
      }
      // Only the focus counts here: the system's own question puts the app in the background on Android.
      if (!focused.current) return rest();
      // With the phone's location off a watch would only run out of time.
      if (!(await Location.hasServicesEnabledAsync())) {
        asked.current = false;
        setServicesOff(true);
        setGeoState('denied');
        return;
      }
      setServicesOff(false);
      if (!live()) return rest();
      setGeoState((g) => (g === 'on' ? g : 'locating'));
      // Indoors a first fix can take the whole time limit, so the last known one shows at once.
      Location.getLastKnownPositionAsync({ maxAge: RECENT_FIX_MS }).then(
        (pos) => {
          if (pos && live()) take(pos);
        },
        (err: unknown) => console.warn('useMapLocation last known fix', err),
      );
      const sub = await Location.watchPositionAsync(latest.current.options, take, (reason) => {
        console.warn('useMapLocation watch', reason);
        weak();
      });
      if (!live()) {
        sub.remove();
        return rest();
      }
      watch.current = sub;
      clearTimeout(noFixTimer.current);
      noFixTimer.current = setTimeout(weak, NO_FIX_TIMEOUT_MS);
    } catch (err) {
      console.warn('useMapLocation start', err);
      weak();
    } finally {
      starting.current = false;
    }
  }, [rest, take, weak]);

  const locate = useCallback(() => {
    asked.current = true;
    if (geoState !== 'on') drop();
    void start(true);
  }, [geoState, drop, start]);

  const openSettings = useCallback(() => {
    if (servicesOff && Platform.OS === 'android') {
      Location.enableNetworkProviderAsync().then(locate, () => void Linking.openSettings());
      return;
    }
    void Linking.openSettings();
  }, [servicesOff, locate]);

  const resume = useCallback(() => {
    const wantsLocation = latest.current.auto || asked.current;
    if (shouldResume({ focused: focused.current, appState: AppState.currentState, wantsLocation })) void start(false);
  }, [start]);
  const stop = useCallback(() => {
    drop();
    rest();
  }, [drop, rest]);

  // The tab stays mounted, so the watch ends with the focus. The fix keeps its time: the model drops it once it is old.
  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      resume();
      return () => {
        focused.current = false;
        stop();
      };
    }, [resume, stop]),
  );
  // An app in the background keeps a foreground watch alive, so end it there.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      const action = appStateAction(next);
      if (action === 'stop') stop();
      else if (action === 'resume') resume();
    });
    return () => sub.remove();
  }, [resume, stop]);
  useEffect(() => drop, [drop]);

  // A new accuracy needs a new watch.
  const running = useRef(options);
  useEffect(() => {
    if (running.current === options) return;
    running.current = options;
    if (!watch.current) return;
    drop();
    void start(false);
  }, [options, drop, start]);

  const atMs = fix?.atMs;
  useEffect(() => {
    if (geoState !== 'on' || atMs === undefined) return;
    const id = setInterval(() => {
      if (Date.now() - atMs < OLD_FIX_MS || !watch.current) return;
      drop();
      void start(false);
    }, OLD_FIX_MS / 4);
    return () => clearInterval(id);
  }, [geoState, atMs, drop, start]);

  return { fix, geoState, locate, openSettings };
}

/** Tells where the phone points while `on`, in degrees from north, and null when the compass cannot say. */
export function useMapHeading(on: boolean, tell: (degrees: number | null) => void): void {
  useEffect(() => {
    if (!on) return;
    let live = true;
    let sub: Location.LocationSubscription | null = null;
    let told: number | null = null;
    const say = (next: number | null) => {
      if (next === told) return;
      if (next !== null && told !== null && Math.abs(((next - told + 540) % 360) - 180) < TURN_DEG) return;
      told = next;
      tell(next);
    };
    Location.watchHeadingAsync((reading) => {
      if (live) say(needsCalibration(reading.accuracy) ? null : Math.round(headingFromReading(reading)));
    }).then(
      (next) => {
        if (live) sub = next;
        else next.remove();
      },
      // A phone without a compass: the dot has no nose.
      (err: unknown) => console.warn('useMapHeading', err),
    );
    return () => {
      live = false;
      sub?.remove();
      tell(null);
    };
  }, [on, tell]);
}
