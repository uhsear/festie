// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useEffect, useMemo, useState } from 'react';
import { View, Text, ScrollView } from 'react-native';
import { router } from 'expo-router';
import * as SMS from 'expo-sms';
import { Ionicons } from '@expo/vector-icons';
import { useCrewStore, useFestivalDataStore } from '@festie/shared/stores';
import { buildHandoffSms, pickShareMeetingPoint, resolveFestivalTimeZone } from '@festie/shared/utils';
import { useFestivalReadOnly } from '@festie/shared/hooks';
import { useTokens, makeStyles, typeStyle } from '../hooks/useTokens';
import { useListBottomInset } from '../hooks/useListBottomInset';
import { useNow } from '../hooks/useNow';
import { useAnnounceIos } from '../hooks/useAnnounce';
import Button from './Button';
import EmptyState from './EmptyState';

// ── SMS handoff (last-resort P2P) ──────────────────────────────────────────
// When QR/in-app sharing isn't possible (no shared app, friend across the
// venue), fall back to a plain text. We prefill the composer with the meeting
// point label + a universal Google Maps link (works in any messaging app, no
// Festie required) + an optional festie:// deep link for crew who DO have the
// app. We open the native composer only — we never send, and the OS does not
// tell us if the message was delivered. The copy says so honestly.

/**
 * Renders the SMS-handoff CTA. Guards on SMS.isAvailableAsync so we never offer
 * a dead button on a device without SMS (tablet / simulator).
 */
export default function SmsHandoff() {
  const t = useTokens();
  const styles = useStyles();
  const bottomPad = useListBottomInset();
  const readOnly = useFestivalReadOnly();

  const meetingPoints = useCrewStore((s) => s.meetingPoints);
  const currentFestivalId = useFestivalDataStore((s) => s.currentFestivalId);
  const currentFestival = useFestivalDataStore((s) => s.currentFestival);
  const activeCrew = useCrewStore((s) => s.activeCrew);
  // A crew from another festival never leaks its meeting point or Plan B into this festival's text.
  // Compares the id the link below uses: it changes before currentFestival while a festival switch loads.
  const crew = activeCrew && (!activeCrew.festivalId || activeCrew.festivalId === currentFestivalId) ? activeCrew : null;
  const planB = crew?.homeBasePlanB ?? null;
  const timeZone = resolveFestivalTimeZone(currentFestival);

  const [available, setAvailable] = useState<boolean | null>(null);
  const [status, setStatus] = useState<{ text: string; failed: boolean } | null>(null);
  useAnnounceIos(status?.text);

  useEffect(() => {
    let active = true;
    SMS.isAvailableAsync()
      .then((ok) => {
        if (active) setAvailable(ok);
      })
      .catch(() => {
        if (active) setAvailable(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Ticks so the active meeting point stays current without an impure Date.now()
  // in the memo factory (react-hooks/purity).
  const now = useNow();
  const meetingPoint = useMemo(() => (crew ? pickShareMeetingPoint(meetingPoints, now) : null), [crew, meetingPoints, now]);
  const message = useMemo(
    () => buildHandoffSms({ meetingPoint, planB, festivalId: currentFestivalId, timeZone }),
    [meetingPoint, planB, currentFestivalId, timeZone],
  );

  const openComposer = async () => {
    if (!message) return;
    setStatus(null);
    try {
      // No recipients — let the user pick from their contacts in the composer.
      const { result } = await SMS.sendSMSAsync([], message);
      if (result === 'sent') {
        setStatus({ text: 'Message sent from your Messages app.', failed: false });
      } else if (result === 'cancelled') {
        setStatus({ text: 'Nothing was sent. Tap Open messages to try again.', failed: true });
      } else {
        // Android reports 'unknown': it cannot tell sent from cancelled.
        setStatus({ text: "Messages opened. Festie can't tell if you sent it.", failed: false });
      }
    } catch {
      setStatus({ text: "Couldn't open your messaging app. Tap Open messages to try again.", failed: true });
    }
  };

  if (available === false) {
    return (
      <EmptyState
        icon="chatbubble-ellipses-outline"
        title="Texting isn't available"
        message="This device can't send SMS. Try the QR share instead — it works fully offline."
      />
    );
  }

  if (!meetingPoint && !planB) {
    return (
      <EmptyState
        icon="chatbubble-outline"
        title="No meeting point to text"
        message={readOnly ? 'This festival has ended.' : 'Set an active meeting point for your crew first, then you can text it to anyone.'}
        action={readOnly ? undefined : { label: 'Set a meeting point', onPress: () => router.push({ pathname: '/(tabs)/crew', params: { tab: 'find' } }) }}
      />
    );
  }

  return (
    <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottomPad }]}>
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          {/* Aqua, not coral: sharing a meeting point is a neutral navigation
              action; coral is reserved for danger/SOS (one-accent rule). */}
          <Ionicons name="navigate" size={t.iconSize.action} color={t.colors.accent.aqua} />
          <Text accessibilityRole="header" style={styles.cardTitle}>Text the meeting point to your crew</Text>
        </View>
        <View style={styles.preview}>
          <Text style={styles.previewText}>{message}</Text>
        </View>
      </View>

      <Button
        label="Open messages"
        icon="send"
        onPress={openComposer}
        disabled={available == null}
        accessibilityHint="Opens the SMS composer prefilled with the meeting point"
      />

      {status ? (
        <Text style={[styles.status, status.failed && styles.statusFailed]} accessibilityLiveRegion="polite">{status.text}</Text>
      ) : null}

      <Text style={styles.disclaimer}>You choose who gets it.</Text>
    </ScrollView>
  );
}

const useStyles = makeStyles((t) => ({
  content: {
    padding: t.spacing[4],
    gap: t.spacing[3],
  },
  card: {
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.secondary,
    padding: t.spacing[4],
    gap: t.spacing[2],
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  cardTitle: {
    ...typeStyle('label'),
    color: t.colors.text.primary,
  },
  preview: {
    borderRadius: t.radii.default,
    backgroundColor: t.colors.bg.primary,
    padding: t.spacing[3],
  },
  previewText: {
    ...typeStyle('body'),
    color: t.colors.text.secondary,
  },
  // CTA migrated to components/Button (F8).
  status: {
    ...typeStyle('caption'),
    color: t.colors.text.secondary,
    textAlign: 'center',
  },
  statusFailed: {
    color: t.colors.accent.amber,
  },
  disclaimer: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
    textAlign: 'center',
  },
}));
