// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * MeetingPointCompass.tsx — M5 proximity compass (mobile-only).
 *
 * Points an on-screen arrow at a SAVED meeting-point coord, or at a crewmate's
 * last shared position (which they chose to share), and shows the
 * straight-line distance. Heading (true north when known) and the viewer's
 * position both come from expo-location watchers, so distance and arrow update
 * as you walk; the bearing/distance math is the pure shared geo util.
 *
 * OFFLINE-HONEST: the compass itself is 100% on-device and uses ZERO network. The
 * distance is straight-line ("as the crow flies"), not routed — the copy says so.
 * For a crewmate the caller passes a note saying it is where they last shared.
 *
 * Graceful degradation: permission-denied, sensor-unavailable, and no-coords
 * (legacy free-text meeting point) states each render an honest explanation
 * instead of a spinning or bogus arrow.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, ScrollView, ActivityIndicator, Linking, Platform, AccessibilityInfo } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { buildPursuit, relativeArrowAngle, COMPASS_COPY, MAP_COPY, NAVIGATE_GLYPH_OFFSET_DEG } from '@festie/shared/utils';
import type { Coord } from '@festie/shared/utils';
import { useFestivalModeStore } from '@festie/shared/stores';
import { FIND_FRIEND_COPY, LIVE_SHARE_COPY } from '@festie/shared/constants';
import { headingFromReading, needsCalibration, smoothHeading, trackArrival, type Arrivals } from '../lib/compass';
import { describeDirection } from '../lib/compassDirection';
import Button from './Button';
import FestieIcon from './FestieIcon';
import { PlantedFlag } from './LivingFlag';
import { useTokens, makeStyles, typeStyle, typeScaleCap, useLargeText, MAX_FONT_SCALE } from '../hooks/useTokens';
import { useAnnounceIos } from '../hooks/useAnnounce';
import DisplayWords from './DisplayWords';
import { useReduceMotion } from '../hooks/useReduceMotion';

/** A saved meeting-point target: a label plus its captured coords. */
export interface MeetingPointTarget {
  label: string;
  latitude: number;
  longitude: number;
}

interface MeetingPointCompassProps {
  target: MeetingPointTarget;
  /** Replaces the default honesty line. */
  note?: string;
  /** Extra line under the note, same style. */
  subNote?: string;
  /** The target is a crew meeting point: arriving plants the flag there. Never for a person or an SOS. */
  planted?: boolean;
}

const SMOOTHING_ALPHA = 0.15; // low-pass factor — small = calm needle
const REDUCE_MOTION_INTERVAL_MS = 400;
const NO_FIX_TIMEOUT_MS = 20_000;
// A device without a magnetometer often subscribes fine and then never emits.
const NO_HEADING_TIMEOUT_MS = 5_000;
// The spoken direction changes at most this often so it does not drown navigation.
const DIRECTION_ANNOUNCE_MS = 3_000;

type Phase = 'init' | 'denied' | 'no-sensor' | 'no-fix' | 'no-coords' | 'ready';

export default function MeetingPointCompass({ target, note, subNote, planted = false }: MeetingPointCompassProps) {
  const t = useTokens();
  const styles = useStyles();
  const reduceMotion = useReduceMotion();
  const largeText = useLargeText();

  // Memoized on the coord primitives. The sensor/GPS effect depends only on
  // `hasTarget`, so a moving target never restarts the watchers.
  const targetCoord: Coord | null = useMemo(
    () =>
      Number.isFinite(target.latitude) && Number.isFinite(target.longitude)
        ? { latitude: target.latitude, longitude: target.longitude }
        : null,
    [target.latitude, target.longitude],
  );

  const hasTarget = targetCoord != null;
  const lowPowerMode = useFestivalModeStore((s) => s.lowPowerMode);
  const [phase, setPhase] = useState<Phase>(targetCoord ? 'init' : 'no-coords');
  // Smoothed, degrees CW from north; null until the first reading so the arrow
  // never points as if the phone faced north.
  const [heading, setHeading] = useState<number | null>(null);
  const [origin, setOrigin] = useState<Coord | null>(null);
  const [calibrate, setCalibrate] = useState(false);
  const [retry, setRetry] = useState(0);
  // Permission is granted but the device's Location Services are off, so a watch would only time out.
  const [servicesOff, setServicesOff] = useState(false);
  const smoothedRef = useRef<number | null>(null);

  // ── Permission, then GPS + heading watchers ──────────────────────────────
  useEffect(() => {
    if (!hasTarget) return;
    let cancelled = false;
    let hasOrigin = false;
    let hasHeading = false;
    let posSub: Location.LocationSubscription | null = null;
    let headSub: Location.LocationSubscription | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let headingTimer: ReturnType<typeof setTimeout> | null = null;
    let lastHeadingAt = 0;

    const noFix = () => {
      if (!cancelled && !hasOrigin) setPhase('no-fix');
    };

    (async () => {
      let granted = false;
      try {
        granted = (await Location.requestForegroundPermissionsAsync()).granted;
      } catch {
        granted = false;
      }
      if (cancelled) return;
      if (!granted) {
        setServicesOff(false);
        setPhase('denied');
        return;
      }
      let servicesOn = true;
      try {
        servicesOn = await Location.hasServicesEnabledAsync();
      } catch {
        servicesOn = true; // unknown: let the watch try and fall back to the no-fix state
      }
      if (cancelled) return;
      if (!servicesOn) {
        setServicesOff(true);
        setPhase('denied');
        return;
      }
      setServicesOff(false);

      timer = setTimeout(noFix, NO_FIX_TIMEOUT_MS);
      const onFix = (pos: Location.LocationObject) => {
        if (cancelled) return;
        hasOrigin = true;
        if (timer) clearTimeout(timer);
        setOrigin({ latitude: pos.coords.latitude, longitude: pos.coords.longitude });
        setPhase((p) => (p === 'no-sensor' ? p : 'ready'));
      };
      const opts = lowPowerMode
        ? { accuracy: Location.Accuracy.Balanced, distanceInterval: 3, timeInterval: 10000 }
        : { accuracy: Location.Accuracy.High, distanceInterval: 3, timeInterval: 4000 };
      try {
        const sub = await Location.watchPositionAsync(opts, onFix, noFix);
        if (cancelled) sub.remove();
        else posSub = sub;
      } catch {
        noFix();
      }
      if (cancelled) return;

      headingTimer = setTimeout(() => {
        if (!cancelled && !hasHeading) setPhase((p) => (p === 'no-fix' ? p : 'no-sensor'));
      }, NO_HEADING_TIMEOUT_MS);
      try {
        const sub = await Location.watchHeadingAsync((h) => {
          if (cancelled) return;
          if (!hasHeading) {
            hasHeading = true;
            if (headingTimer) clearTimeout(headingTimer);
            setPhase((p) => (p === 'no-sensor' ? (hasOrigin ? 'ready' : 'init') : p));
          }
          const next = smoothHeading(smoothedRef.current, headingFromReading(h), SMOOTHING_ALPHA);
          smoothedRef.current = next;
          setCalibrate(needsCalibration(h.accuracy));
          // Reduce-motion: slow the needle to ~2.5fps to avoid continuous fast rotation.
          const now = Date.now();
          if (reduceMotion && now - lastHeadingAt < REDUCE_MOTION_INTERVAL_MS) return;
          lastHeadingAt = now;
          setHeading(next);
        });
        if (cancelled) sub.remove();
        else headSub = sub;
      } catch {
        if (headingTimer) clearTimeout(headingTimer);
        if (!cancelled) setPhase((p) => (p === 'no-fix' ? p : 'no-sensor'));
      }
    })();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      if (headingTimer) clearTimeout(headingTimer);
      posSub?.remove();
      headSub?.remove();
    };
  }, [hasTarget, reduceMotion, lowPowerMode, retry]);

  // ── Derived bearing / distance / arrow rotation ──────────────────────────
  // Memoized because every heading reading renders this, and the distance label reads the device locale.
  const p = useMemo(() => buildPursuit(origin, targetCoord), [origin, targetCoord]);
  const distanceM = p.distanceM;
  const arrowAngle = heading == null ? NaN : relativeArrowAngle(p.bearingDeg, heading);
  const hasFix = Number.isFinite(arrowAngle);

  // This component stays mounted when a chip changes the target, so arrivals are kept per place.
  const place = planted ? `${target.latitude},${target.longitude}` : '';
  const [arrivals, setArrivals] = useState<Arrivals>({ planting: null, seen: {} });
  if (Number.isFinite(distanceM)) {
    const next = trackArrival(arrivals, place, p.arrived);
    if (next !== arrivals) setArrivals(next);
  }

  // The direction text only changes per 45 degree sector. It is also rate-limited so a
  // wobbling needle cannot flood a screen reader.
  const direction = describeDirection(arrowAngle, p.compass);
  const [spokenDirection, setSpokenDirection] = useState('');
  const lastSpokenAtRef = useRef(0);
  useEffect(() => {
    const wait = Math.max(0, lastSpokenAtRef.current + DIRECTION_ANNOUNCE_MS - Date.now());
    const id = setTimeout(() => {
      lastSpokenAtRef.current = Date.now();
      setSpokenDirection(direction);
      // Android reads the live region below; iOS ignores it, so announce there.
      if (direction && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(direction);
    }, wait);
    return () => clearTimeout(id);
  }, [direction]);

  // accessibilityLiveRegion is Android-only, so VoiceOver hears the progress and calibration states here.
  const arrived = p.arrived && (phase === 'ready' || phase === 'no-sensor');
  const gettingBearings =
    !arrived && (phase === 'no-sensor' && !Number.isFinite(distanceM)) || (phase === 'ready' && !hasFix) || phase === 'init';
  useAnnounceIos(arrived ? MAP_COPY.arrived : null);
  useAnnounceIos(gettingBearings ? COMPASS_COPY.gettingBearings : null);
  useAnnounceIos(phase === 'ready' && hasFix && calibrate ? COMPASS_COPY.calibrate : null);

  const openLocationSettings = () => {
    if (servicesOff && Platform.OS === 'android') {
      Location.enableNetworkProviderAsync().then(
        () => {
          setPhase('init');
          setRetry((n) => n + 1);
        },
        () => void Linking.openSettings(),
      );
      return;
    }
    void Linking.openSettings();
  };

  // ── Non-ready states ─────────────────────────────────────────────────────
  if (phase === 'no-coords') {
    return (
      <View style={styles.stateCard}>
        {/* hero exception: full-screen state glyph, not a token-scale icon */}
        <FestieIcon name="meet" size={t.iconSize.xl} color={t.colors.text.muted} />
        <Text style={styles.stateTitle} maxFontSizeMultiplier={typeScaleCap('title')}>{COMPASS_COPY.noCoordsTitle}</Text>
        <Text style={styles.stateBody} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {COMPASS_COPY.noCoordsBody(target.label)}
        </Text>
      </View>
    );
  }

  if (phase === 'denied') {
    return (
      <View style={styles.stateCard}>
        {/* hero exception: full-screen state glyph, not a token-scale icon */}
        <Ionicons name="location-outline" size={t.iconSize.xl} color={t.colors.accent.amber} />
        <Text style={styles.stateTitle} maxFontSizeMultiplier={typeScaleCap('title')}>
          {servicesOff ? COMPASS_COPY.locationOffTitle : COMPASS_COPY.permissionTitle}
        </Text>
        <Text style={styles.stateBody} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {servicesOff
            ? COMPASS_COPY.servicesOffBody(target.label, Platform.OS === 'android')
            : COMPASS_COPY.permissionBody(target.label)}
        </Text>
        <Button
          label={servicesOff && Platform.OS === 'android' ? COMPASS_COPY.turnOnLocation : LIVE_SHARE_COPY.openSettings}
          onPress={openLocationSettings} />
        <Button
          label={MAP_COPY.tryAgain}
          variant="secondary"
          onPress={() => {
            setPhase('init');
            setRetry((n) => n + 1);
          }}
        />
      </View>
    );
  }

  if (phase === 'no-fix') {
    return (
      <View style={styles.stateCard}>
        {/* hero exception: full-screen state glyph, not a token-scale icon */}
        <Ionicons name="location-outline" size={t.iconSize.xl} color={t.colors.accent.amber} />
        <Text style={styles.stateTitle} maxFontSizeMultiplier={typeScaleCap('title')}>{COMPASS_COPY.noFixTitle}</Text>
        <Text style={styles.stateBody} maxFontSizeMultiplier={MAX_FONT_SCALE}>{COMPASS_COPY.noFixBody}</Text>
        <Button label={MAP_COPY.tryAgain} onPress={() => {
            setPhase('init');
            setRetry((n) => n + 1);
          }} />
      </View>
    );
  }

  // Within the arrival radius the bearing is GPS noise: say so instead of spinning an arrow.
  if (arrived) {
    return (
      <ScrollView contentContainerStyle={styles.stateScroll} nestedScrollEnabled>
        {planted ? (
          <PlantedFlag key={place} size={largeText ? 64 : 112} color={t.colors.accent.aqua} planting={arrivals.planting === place} />
        ) : (
          // hero exception: full-screen state glyph, not a token-scale icon
          <Ionicons name="checkmark-circle-outline" size={t.iconSize.xl} color={t.colors.accent.aqua} />
        )}
        <Text
          style={styles.stateTitle}
          maxFontSizeMultiplier={typeScaleCap('title')}
          accessibilityRole="text"
          accessibilityLiveRegion="polite"
        >
          {MAP_COPY.arrived}
        </Text>
        <Text style={styles.stateBody} maxFontSizeMultiplier={MAX_FONT_SCALE}>{COMPASS_COPY.arrivedBody(target.label)}</Text>
        {subNote ? <Text style={styles.honest} maxFontSizeMultiplier={MAX_FONT_SCALE}>{subNote}</Text> : null}
      </ScrollView>
    );
  }

  if (phase === 'no-sensor') {
    return (
      <ScrollView contentContainerStyle={styles.stateScroll} nestedScrollEnabled>
        {/* hero exception: full-screen state glyph, not a token-scale icon */}
        <Ionicons name="compass-outline" size={t.iconSize.xl} color={t.colors.text.muted} />
        <Text style={styles.stateTitle} maxFontSizeMultiplier={typeScaleCap('title')}>{COMPASS_COPY.noSensorTitle}</Text>
        <Text style={styles.stateBody} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {COMPASS_COPY.noSensorBody}
        </Text>
        {Number.isFinite(distanceM) ? (
          <Text
            style={styles.distance}
            maxFontSizeMultiplier={typeScaleCap('display-lg')}
            accessibilityRole="text"
            accessibilityLabel={FIND_FRIEND_COPY.distanceA11y(p.distanceLabel, target.label)}
          >
            <DisplayWords text={p.distanceLabel} fontSize={styles.distance.fontSize} />
          </Text>
        ) : (
          <View style={styles.waiting} accessible accessibilityRole="progressbar" accessibilityLiveRegion="polite">
            <ActivityIndicator color={t.colors.accent.aqua} />
            <Text style={styles.stateBody} maxFontSizeMultiplier={MAX_FONT_SCALE}>{COMPASS_COPY.gettingBearings}</Text>
          </View>
        )}
        {Number.isFinite(distanceM) && p.etaLabel !== '—' ? <Text style={styles.honest} maxFontSizeMultiplier={MAX_FONT_SCALE}>{FIND_FRIEND_COPY.walkEta(p.etaLabel)}</Text> : null}
        <Text style={styles.honest} maxFontSizeMultiplier={MAX_FONT_SCALE}>{note ?? COMPASS_COPY.defaultNote}</Text>
        {subNote ? <Text style={styles.honest} maxFontSizeMultiplier={MAX_FONT_SCALE}>{subNote}</Text> : null}
      </ScrollView>
    );
  }

  if (phase === 'init' || !hasFix) {
    return (
      <View style={styles.stateCard} accessible accessibilityRole="progressbar" accessibilityLiveRegion="polite">
        <ActivityIndicator color={t.colors.accent.aqua} />
        <Text style={styles.stateBody} maxFontSizeMultiplier={MAX_FONT_SCALE}>{COMPASS_COPY.gettingBearings}</Text>
      </View>
    );
  }

  // ── Ready: arrow + distance ──────────────────────────────────────────────
  // Scrolls so large Dynamic Type never pushes the notes off the bottom of a bounded host (the SOS modal).
  return (
    <ScrollView contentContainerStyle={styles.container} nestedScrollEnabled>
      <Text style={styles.label} numberOfLines={2} maxFontSizeMultiplier={typeScaleCap('title')}>
        {target.label}
      </Text>

      {/*
        a11y: The dial is a decorative, animated visual aid — the arrow rotates
        with the live compass heading, which a static image role/label can
        neither convey nor keep current. So the dial itself is hidden from the
        a11y tree (importantForAccessibility/accessibilityElementsHidden) and the
        meaningful direction and distance are surfaced as text below. Only the
        direction line is a live region, and it is throttled (see above), so the
        heading ticks do not drown out navigation.
      */}
      <View style={styles.dial} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <View style={[styles.arrow, { transform: [{ rotate: `${arrowAngle - NAVIGATE_GLYPH_OFFSET_DEG}deg` }] }]}>
          {/* hero exception: the compass dial's arrow, not a token-scale icon */}
          <Ionicons name="navigate" size={t.iconSize.hero} color={t.colors.accent.aqua} />
        </View>
      </View>

      <Text style={styles.direction} accessibilityRole="text" accessibilityLiveRegion="polite" maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {spokenDirection || direction}
      </Text>
      <Text
        style={styles.distance}
        maxFontSizeMultiplier={typeScaleCap('display-lg')}
        accessibilityRole="text"
        accessibilityLabel={FIND_FRIEND_COPY.distanceA11y(p.distanceLabel, target.label)}
      >
        <DisplayWords text={p.distanceLabel} fontSize={styles.distance.fontSize} />
      </Text>
      {p.etaLabel !== '—' ? <Text style={styles.honest} maxFontSizeMultiplier={MAX_FONT_SCALE}>{FIND_FRIEND_COPY.walkEta(p.etaLabel)}</Text> : null}
      {calibrate ? (
        <Text style={styles.calibrate} accessibilityRole="alert" maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {COMPASS_COPY.calibrate}
        </Text>
      ) : null}
      <Text style={styles.honest} maxFontSizeMultiplier={MAX_FONT_SCALE}>{note ?? COMPASS_COPY.defaultNote}</Text>
      {subNote ? <Text style={styles.honest} maxFontSizeMultiplier={MAX_FONT_SCALE}>{subNote}</Text> : null}
    </ScrollView>
  );
}

const useStyles = makeStyles((t) => ({
  container: {
    flexGrow: 1,
    alignItems: 'center',
    gap: t.spacing[4],
    paddingVertical: t.spacing[6],
    paddingHorizontal: t.spacing[5],
  },
  label: {
    ...typeStyle('title'),
    color: t.colors.text.primary,
    textAlign: 'center',
  },
  dial: {
    width: 200,
    height: 200,
    borderRadius: 100,
    borderWidth: 2,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.secondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  arrow: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  direction: {
    ...typeStyle('body', 600),
    color: t.colors.text.primary,
    textAlign: 'center',
  },
  distance: {
    ...typeStyle('display-lg', 700),
    color: t.colors.text.primary,
  },
  honest: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
    textAlign: 'center',
  },
  calibrate: {
    ...typeStyle('caption'),
    color: t.colors.accent.amber,
    textAlign: 'center',
  },
  stateScroll: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: t.spacing[3],
    paddingVertical: t.spacing[6],
    paddingHorizontal: t.spacing[5],
  },
  stateCard: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: t.spacing[3],
    paddingVertical: t.spacing[6],
    paddingHorizontal: t.spacing[5],
  },
  stateTitle: {
    ...typeStyle('title'),
    color: t.colors.text.primary,
    textAlign: 'center',
  },
  waiting: {
    alignItems: 'center',
    gap: t.spacing[3],
  },
  stateBody: {
    ...typeStyle('body'),
    color: t.colors.text.secondary,
    textAlign: 'center',
  },
}));
