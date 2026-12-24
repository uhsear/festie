// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useMemo } from 'react';
import { View, Text, ScrollView, useWindowDimensions } from 'react-native';
import { router } from 'expo-router';
import QRCode from 'react-native-qrcode-svg';
import { selectMyPicks, useCrewStore, useFestivalDataStore } from '@festie/shared/stores';
import {
  encodePlanSnapshot,
  buildPlanSnapshotInput,
  buildPlanQrUrl,
  MAX_ENCODED_LENGTH,
} from '@festie/shared/utils';
import { useFestivalReadOnly } from '@festie/shared/hooks';
import { planBLine, SET_SHEET_COPY } from '@festie/shared/constants';
import { colors } from '@festie/shared/tokens';
import type { CrewMeetingPoint, Priority } from '@festie/shared/types';
import { makeStyles, typeStyle, useTokens } from '../hooks/useTokens';
import { useListBottomInset } from '../hooks/useListBottomInset';
import { useNow } from '../hooks/useNow';
import EmptyState from './EmptyState';
import { qrQuietZone } from './manage/FestivalLinkPoster';

// ── Snapshot assembly (offline-native, zero network) ───────────────────────
// Builds the compact P2P snapshot ENTIRELY from the persisted stores already in
// memory — currentFestival + the viewer's picks (festivalDataStore) and the
// active meeting point (crewStore). No fetches: this works on a dead-signal
// device. Picks are priority-ranked (must > want > maybe) and capped to MAX_PICKS
// so an over-long plan still produces a single scannable code; the codec also
// truncates defensively.

/**
 * Renders a QR code of the encoded plan snapshot. A nearby crew member scans it
 * (PlanQRScan) to import the plan onto their own device with NO internet on
 * either phone.
 */
export default function PlanQRShare({ onScan }: { onScan: () => void }) {
  const t = useTokens();
  const styles = useStyles();
  const { width } = useWindowDimensions();
  const bottomPad = useListBottomInset();
  const readOnly = useFestivalReadOnly();

  const currentFestival = useFestivalDataStore((s) => s.currentFestival);
  // A guest's picks live outside currentProfile, so read the viewer's picks through the selector.
  const myPicks = useFestivalDataStore(selectMyPicks);
  const meetingPoints = useCrewStore((s) => s.meetingPoints);
  const activeCrew = useCrewStore((s) => s.activeCrew);
  // A crew from another festival never leaks its Plan B into this festival's code.
  const planB = activeCrew && activeCrew.festivalId === currentFestival?.id ? activeCrew.homeBasePlanB ?? null : null;
  // Ticks so the "active now" share meeting point stays current without an
  // impure Date.now() in the memo factory (react-hooks/purity).
  const now = useNow();

  const { encoded, picksCount, meetingPoint, tooLong } = useMemo(() => {
    if (!currentFestival) {
      return {
        encoded: null as string | null,
        picksCount: 0,
        meetingPoint: null as CrewMeetingPoint | null,
        tooLong: false,
      };
    }

    const { input, picksCount, meetingPoint: mp } = buildPlanSnapshotInput({
      festival: currentFestival,
      picks: (myPicks ?? undefined) as Record<string, Priority> | undefined,
      meetingPoints,
      nowMs: now,
      planB,
    });

    const enc = encodePlanSnapshot(input);
    return {
      encoded: enc,
      picksCount,
      meetingPoint: mp,
      tooLong: enc.length > MAX_ENCODED_LENGTH,
    };
  }, [currentFestival, myPicks, meetingPoints, now, planB]);

  if (!currentFestival) {
    return (
      <EmptyState
        illustration="picks"
        title="No picks to share yet"
        message="Open a festival and add a few picks, then come back to share them."
      />
    );
  }

  // Defensive: the codec is size-bounded, but if a plan somehow exceeds the
  // scannable limit, say so honestly rather than render an unscannable code.
  if (!encoded || tooLong) {
    return (
      <EmptyState
        icon="warning-outline"
        title="Too many picks for one code"
        message="A QR code can only hold so much. Trim a few picks and try again, or use the Link tab to send everything."
        action={{ label: 'Open my picks', onPress: () => router.navigate('/(tabs)/picks') }}
      />
    );
  }

  if (picksCount === 0 && !meetingPoint) {
    return (
      <EmptyState
        illustration="picks"
        title={readOnly ? 'No picks to share' : 'No picks to share yet'}
        message={readOnly ? SET_SHEET_COPY.picksClosed : 'Add a few picks, then come back to share them.'}
        action={{ label: "Scan a friend's QR", onPress: onScan }}
        secondaryAction={readOnly ? undefined : { label: 'Browse the lineup', onPress: () => router.navigate('/(tabs)') }}
      />
    );
  }

  const url = buildPlanQrUrl(encoded);
  const size = Math.min(272, width - 2 * t.spacing[4]);

  return (
    <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottomPad }]}>
      <Text accessibilityRole="header" style={styles.heading}>{currentFestival.name}</Text>
      <Text style={styles.sub}>
        {picksCount} pick{picksCount === 1 ? '' : 's'}
        {meetingPoint ? ` · meet at ${meetingPoint.label}` : ''}
      </Text>
      {planB ? <Text style={styles.sub}>{planBLine(planB)}</Text> : null}

      <View
        style={styles.qrCard}
        accessible
        accessibilityLabel="QR code that opens your picks in a browser"
      >
        <QRCode
          value={url}
          size={size}
          quietZone={qrQuietZone(url, size)}
          // High-contrast on a light tile so cameras lock fast in low festival light.
          color={colors.bg.primary}
          backgroundColor="#FFFFFF"
          // M error correction keeps the code small and scannable for our bounded payload.
          ecl="M"
        />
      </View>

      <Text style={styles.instructions}>Any phone camera can open this. No signal? Scan it in Festie.</Text>
    </ScrollView>
  );
}

const useStyles = makeStyles((t) => ({
  content: {
    padding: t.spacing[4],
    gap: t.spacing[3],
    alignItems: 'center',
  },
  heading: {
    ...typeStyle('title'),
    color: t.colors.text.primary,
    textAlign: 'center',
  },
  sub: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
    textAlign: 'center',
  },
  qrCard: {
    borderRadius: t.radii.default,
    overflow: 'hidden',
  },
  instructions: {
    ...typeStyle('body'),
    color: t.colors.text.secondary,
    textAlign: 'center',
  },
}));
