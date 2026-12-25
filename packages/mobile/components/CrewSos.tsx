// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

/**
 * CrewSos — safety-critical SOS surface for the active crew.
 *
 * Raising lives in the one app-wide SosControl (components/SosControl.tsx), not here, so the
 * SOS control never moves between screens. This surface only receives:
 *  RECEIVE — when `sos:raised` broadcasts land in the liveLocationStore, a
 *     prominent banner names the raiser (with a warning haptic), lets any crew
 *     member open "Guide me" to the SOS coordinate to walk toward them, and lets
 *     the raiser (or anyone) clear it ("I'm safe").
 *
 * MULTIPLE SOS: the store exposes `activeSosList` (newest first); more than one
 * crew member can have an SOS up at once. We render EVERY active SOS as its own
 * banner (each with its raiser + a confirm-gated clear). With exactly one active
 * SOS the surface is visually identical to the original single-SOS banner.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, Alert, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import type { SosEntry } from '@festie/shared/types';
import { clearCrewSos, sosErrorMessage } from '@festie/shared/services';
import { useLiveLocationStore } from '@festie/shared/stores';
import { useTokens, makeStyles, typeStyle } from '../hooks/useTokens';
import { useHaptics } from '../hooks/useHaptics';
import { isMissedCheckin, sosCardTitle, sosSeenLabel } from '@festie/shared/utils';
import { ACTIVE_SOS_COPY } from '@festie/shared/constants';
import { guideHref } from '../lib/guideRoute';
import AppPressable from './AppPressable';

interface CrewSosProps {
  crewId: string;
  currentUserId: string;
}

const hasPosition = ({ position }: SosEntry): boolean =>
  position != null && Number.isFinite(position.lat) && Number.isFinite(position.lng);

export default function CrewSos({ crewId, currentUserId }: CrewSosProps) {
  const t = useTokens();
  const router = useRouter();
  const styles = useStyles();
  const haptics = useHaptics();

  // Render ALL active SOS for this crew. Select the stable array from the store
  // (its reference only changes when an SOS mutates) and crew-filter via useMemo
  // so we never return a fresh array from the selector (which would thrash the
  // useSyncExternalStore snapshot). The store is already scoped to the active
  // crew, but guard anyway so a stale entry never leaks across crews.
  const activeSosList = useLiveLocationStore((s) => s.activeSosList);
  const sosList = useMemo(
    () => activeSosList.filter((e) => e.crewId === crewId),
    [activeSosList, crewId],
  );

  // Which raiser's clear is currently in flight (per-SOS, so one clear's spinner
  // doesn't disable every banner's button).
  const [clearingId, setClearingId] = useState<string | null>(null);

  // Warning haptic + screen-reader announcement on each NEW incoming SOS from
  // someone else. Keyed on `userId|raisedAt` so re-renders don't re-buzz and a
  // second crew member's SOS still buzzes even while the first is up. The raiser
  // already felt the confirm haptic, so we only buzz for SOS raised by others.
  const buzzedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (sosList.length === 0) {
      buzzedRef.current.clear();
      return;
    }
    const liveKeys = new Set(sosList.map((s) => `${s.userId}|${s.raisedAt}`));
    // Forget cleared SOS so a re-raise by the same person buzzes again.
    for (const key of buzzedRef.current) {
      if (!liveKeys.has(key)) buzzedRef.current.delete(key);
    }
    // sosList is newest-first, so the first unseen entry from someone else is
    // the one to announce.
    let sawNew: SosEntry | null = null;
    for (const s of sosList) {
      const key = `${s.userId}|${s.raisedAt}`;
      if (buzzedRef.current.has(key)) continue;
      buzzedRef.current.add(key);
      if (s.userId !== currentUserId && !sawNew) sawNew = s;
    }
    if (sawNew) {
      haptics.heavy();
      // Haptic only. The root SosBanner owns the spoken announcement, so a new SOS is read once.
    }
  }, [sosList, currentUserId, haptics]);

  const doClear = useCallback(
    async (raiserId: string) => {
      if (clearingId) return;
      setClearingId(raiserId);
      try {
        // Pass the raiser so the clear targets that SOS; the broadcast then
        // dismisses just that banner for the whole crew.
        await clearCrewSos(crewId, raiserId);
        haptics.success();
      } catch (err) {
        Alert.alert("Couldn't clear SOS", sosErrorMessage(err, 'clear'));
      } finally {
        setClearingId(null);
      }
    },
    [crewId, clearingId, haptics],
  );

  // Clearing kills a LIVE emergency and any member can do it, so gate it behind a
  // confirm (parity with the raise) — one stray tap must not silently resolve a
  // real SOS.
  const confirmClear = useCallback(
    (sos: SosEntry) => {
      const mine = sos.userId === currentUserId;
      Alert.alert(
        mine ? 'Clear your SOS?' : `Mark ${sos.username}'s SOS resolved?`,
        mine
          ? "This tells your whole crew you're safe and removes the alert for everyone. Only do this once you're actually OK."
          : `This clears ${sos.username}'s active emergency alert for everyone in the crew. Only do this if you know they are safe.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: mine ? "I'm safe" : 'Mark resolved',
            onPress: () => void doClear(sos.userId),
          },
        ],
        { cancelable: true },
      );
    },
    [doClear, currentUserId],
  );

  const renderBanner = (sos: SosEntry) => {
    const isMine = sos.userId === currentUserId;
    const missed = isMissedCheckin(sos);
    // Directions to your own position are no use to the raiser.
    const target = !isMine && hasPosition(sos);
    const clearing = clearingId === sos.userId;
    // Banner View is not `accessible`: an accessible container would merge its buttons into one VoiceOver element.
    return (
      <View key={`${sos.userId}|${sos.raisedAt}`} style={styles.banner}>
        <View style={styles.bannerHead}>
          <Ionicons name="alert-circle" size={t.iconSize.md} color={t.colors.accent.coral} />
          <Text style={styles.bannerTitle} accessibilityRole="alert">{sosCardTitle(sos, isMine)}</Text>
        </View>
        <Text style={styles.bannerBody}>
          {sos.message && !missed
            ? sos.message
            : isMine
              ? 'Your crew has been alerted.'
              : target
                ? 'Tap “Guide me” to walk toward their last location.'
                : ACTIVE_SOS_COPY.noLocation}
        </Text>
        {!missed && sos.message && !isMine && !target ? <Text style={styles.bannerBody}>{ACTIVE_SOS_COPY.noLocation}</Text> : null}
        <Text style={styles.bannerSeen}>{sosSeenLabel(sos)}</Text>
        <View style={styles.bannerActions}>
          {target ? (
            <AppPressable
              style={[styles.bannerButton, styles.bannerButtonPrimary]}
              onPress={() => router.push(guideHref(`sos:${sos.userId}`))}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={`Guide me to ${sos.username}`}
            >
              <Ionicons name="arrow-up" size={t.iconSize.sm} color={t.colors.text.onAccent} />
              <Text style={styles.bannerButtonPrimaryText}>Guide me </Text>
            </AppPressable>
          ) : null}
          <AppPressable
            style={[styles.bannerButton, styles.bannerButtonOutline]}
            onPress={() => confirmClear(sos)}
            disabled={clearing}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={isMine ? "I'm safe, clear my SOS" : `Mark ${sos.username}'s SOS resolved`}
            accessibilityState={{ disabled: clearing, busy: clearing }}
          >
            {clearing ? <ActivityIndicator size="small" color={t.colors.accent.aqua} /> : null}
            {/* Trailing space: Android clips the last glyph of a content-sized label. */}
            <Text style={styles.bannerButtonOutlineText}>{isMine ? "I'm safe " : 'Mark resolved '}</Text>
          </AppPressable>
        </View>
      </View>
    );
  };

  return (
    <View style={styles.wrap}>
      {/* When two or more SOS are live, label the stack so the count is obvious.
          A single SOS stays visually identical to the original banner. */}
      {sosList.length > 1 ? (
        <Text style={styles.stackCount} accessibilityRole="header">
          {sosList.length} active SOS
        </Text>
      ) : null}

      {/* Active SOS banner(s) — whole-crew, newest first. */}
      {sosList.map(renderBanner)}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  wrap: {
    gap: t.spacing[2],
  },
  stackCount: {
    ...typeStyle('label', 700),
    color: t.colors.text.danger,
  },
  banner: {
    gap: t.spacing[2],
    padding: t.spacing[3],
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.accent.coral,
    backgroundColor: t.colors.ring.coral,
  },
  bannerHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  bannerTitle: {
    ...typeStyle('label', 700),
    color: t.colors.text.primary,
    flex: 1,
  },
  bannerBody: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  bannerSeen: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
  },
  bannerActions: {
    flexDirection: 'row',
    gap: t.spacing[2],
    marginTop: t.spacing[1],
  },
  bannerButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: t.spacing[1],
    minHeight: 44,
    paddingHorizontal: t.spacing[3],
    borderRadius: t.radii.default,
  },
  bannerButtonPrimary: {
    // Deepened coral so the white label text clears WCAG AA (4.5:1). Plain
    // accent.coral behind white only reaches ~3.55:1 and FAILS AA; coralStrong
    // reaches ~5.8:1. Keeps the urgent red of a safety action while readable.
    backgroundColor: t.colors.accent.coralStrong,
  },
  bannerButtonPrimaryText: {
    ...typeStyle('label'),
    color: t.colors.text.onAccent,
  },
  bannerButtonOutline: {
    borderWidth: 1,
    borderColor: t.colors.accent.aqua,
  },
  bannerButtonOutlineText: {
    ...typeStyle('label'),
    color: t.colors.accent.aqua,
  },
}));
