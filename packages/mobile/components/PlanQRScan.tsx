// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, ScrollView, AppState, Linking, AccessibilityInfo } from 'react-native';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { mapErrorToUserMessage } from '@festie/shared/services';
import { isOffline } from '@festie/shared/services/offlineQueue';
import { selectMyPicks, useAuthStore, useCrewStore, useFestivalDataStore } from '@festie/shared/stores';
import {
  decodePlanSnapshot,
  extractPlanSnapshotText,
  previewPlanImport,
  applyPlanImport,
  formatTime,
  type PlanSnapshot,
  type PlanImportPreview,
} from '@festie/shared/utils';
import { dayOfStart } from '@festie/shared/utils/calendarDays';
import { PRIORITY_LABELS, planBLine } from '@festie/shared/constants';
import type { FestivalDay, FestivalSet, Priority } from '@festie/shared/types';
import { useTokens, makeStyles, typeStyle } from '../hooks/useTokens';
import { useListBottomInset } from '../hooks/useListBottomInset';
import Button from './Button';
import FestieIcon from './FestieIcon';
import EmptyState from './EmptyState';
import LoadingState from './LoadingState';
import { ArtistNameRuns } from './ArtistName';

// ── Untrusted import with preview (offline-native) ─────────────────────────
// A scanned QR string is fully untrusted, cross-device input. We hand it
// STRAIGHT to the shared codec, which size-bounds + strictly validates it and never
// throws — we only ever act on `{ ok: true }`. We never eval/JSON.parse it
// ourselves. On success we show a preview and write NOTHING until the user taps
// Add; Undo restores the previous values. Writes go through the stores' existing setters (the same offline-queued write paths the rest of the
// app uses), so this works with no signal on either phone, once a signed-in viewer's own picks have loaded.

interface ScanPreview {
  snapshot: PlanSnapshot;
  preview: PlanImportPreview;
  /** Active crew the meeting point can go into; null when none, it is of another festival, or the point is a duplicate. */
  meetingTarget: { id: string; name: string } | null;
  /** The profile compared against; null for a guest, or when no profile is loaded. */
  profileId: string | null;
}

/**
 * Compare a validated snapshot with the local plan. Writes nothing. Picks only
 * import when the snapshot is for the OPEN festival and the set id exists in the
 * loaded schedule (previewPlanImport enforces both). A viewer with no picks, or
 * not joined yet, compares against an empty plan.
 */
export function buildPreview(snapshot: PlanSnapshot): ScanPreview {
  const fest = useFestivalDataStore.getState();
  const crew = useCrewStore.getState();
  const preview = previewPlanImport(snapshot, {
    currentFestivalId: fest.currentFestivalId,
    picks: selectMyPicks(fest) ?? {},
    setIds: new Set((fest.sets as FestivalSet[]).map((s) => s.id)),
  });

  let meetingTarget: ScanPreview['meetingTarget'] = null;
  const mp = snapshot.meetingPoint;
  // The open crew can belong to another festival, and a point added there shows to all its members.
  const crewFits = !crew.activeCrew?.festivalId || crew.activeCrew.festivalId === fest.currentFestivalId;
  if (mp && crew.activeCrew && crewFits && !preview.festivalMismatch) {
    // Epsilon-based coord compare: identical points can serialize with tiny
    // floating-point drift across devices, so strict equality would admit a
    // duplicate. ~0.0001° ≈ 11m.
    const dup = crew.meetingPoints.some(
      (p) =>
        p.label === mp.label &&
        p.latitude != null &&
        p.longitude != null &&
        Math.abs(p.latitude - mp.lat) < 0.0001 &&
        Math.abs(p.longitude - mp.lng) < 0.0001,
    );
    if (!dup) meetingTarget = { id: crew.activeCrew.id, name: crew.activeCrew.name };
  }
  return { snapshot, preview, meetingTarget, profileId: fest.currentProfile?.id ?? null };
}

/** Load a signed-in viewer's own picks if they are missing. False when they stay unknown; a guest's are always known. */
async function ensureOwnPicks(): Promise<boolean> {
  const { currentProfile, currentFestivalId, joinFestival } = useFestivalDataStore.getState();
  if (!currentProfile) {
    if (!useAuthStore.getState().user) return true;
    if (!currentFestivalId || isOffline()) return false;
    try {
      await joinFestival(currentFestivalId);
    } catch (err) {
      // The join itself can be what reveals a dead connection and marks the app offline.
      if (isOffline()) return false;
      throw err;
    }
  }
  // An offline join stands in an empty profile under its queue id; the account may still hold picks.
  const id = useFestivalDataStore.getState().currentProfile?.id;
  return !!id && !id.startsWith('POST:/profiles:');
}

/**
 * Add the scanned picks. Compares again first, because the viewer's picks may have loaded since the preview.
 * Null, with nothing written, when those picks are unknown: the import could replace picks the server holds.
 */
export async function importScan(snapshot: PlanSnapshot): Promise<{ scan: ScanPreview; added: number } | null> {
  if (!(await ensureOwnPicks())) return null;
  const scan = buildPreview(snapshot);
  return { scan, added: await applyPlanImport(scan.preview, useFestivalDataStore.getState().bulkSavePicks) };
}

/** Undo an import, unless the viewer signed in since: the old values are then a guest's, not the account's. */
export async function undoScan({ preview, profileId }: ScanPreview): Promise<void> {
  const { currentProfile, restorePicks } = useFestivalDataStore.getState();
  if ((currentProfile?.id ?? null) !== profileId) throw new Error('The profile changed since the import');
  await restorePicks(preview.previous);
}

export async function addMeetingPoint(snapshot: PlanSnapshot, crewId: string): Promise<void> {
  const mp = snapshot.meetingPoint;
  if (!mp) return;
  await useCrewStore.getState().createMeetingPoint(crewId, {
    label: mp.label,
    location: mp.label,
    type: 'during',
    latitude: mp.lat,
    longitude: mp.lng,
  });
}

/** "Sat · 7:30 PM · Main Stage · Must" style line for one set in the preview list, as on the web snapshot page. */
function setLine(
  set: FestivalSet | undefined,
  dayByIndex: Map<number, FestivalDay>,
  stageNames: Map<string, string>,
  priority: Priority,
): string {
  if (!set) return PRIORITY_LABELS[priority];
  const day = set.dayIndex != null ? dayByIndex.get(set.dayIndex) : undefined;
  const stage = set.stageName || stageNames.get(set.stageId);
  return [day && dayOfStart(day, set.startTime).label, formatTime(set.startTime), stage, PRIORITY_LABELS[priority]].filter(Boolean).join(' · ');
}

type Phase = 'scanning' | 'preview' | 'importing' | 'done' | 'error';

/**
 * Scans a plan-snapshot QR with the device camera and imports it into the local
 * cache. Treats the scanned string as untrusted (decoded by the shared codec).
 */
export default function PlanQRScan() {
  const t = useTokens();
  const styles = useStyles();

  const bottomPad = useListBottomInset();
  const [permission, requestPermission, getPermission] = useCameraPermissions();
  const [phase, setPhase] = useState<Phase>('scanning');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  // Save, undo and meeting-point failures keep the screen and its Undo/Add button; only decode failures use the error phase.
  const [notice, setNotice] = useState<string | null>(null);
  const [torch, setTorch] = useState(false);
  const [scan, setScan] = useState<ScanPreview | null>(null);
  const [added, setAdded] = useState(0);
  const [undone, setUndone] = useState(false);
  const [meetingAdded, setMeetingAdded] = useState(false);
  const sets = useFestivalDataStore((st) => st.sets) as FestivalSet[];
  const days = useFestivalDataStore((st) => st.days);
  const stages = useFestivalDataStore((st) => st.stages);
  // Guard against the camera firing the scan callback repeatedly for one code.
  const handledRef = useRef(false);

  // Returning from system Settings: re-read the permission so the scanner appears.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void getPermission();
    });
    return () => sub.remove();
  }, [getPermission]);

  const handleScanned = useCallback((result: BarcodeScanningResult) => {
    if (handledRef.current) return;
    handledRef.current = true;

    const decoded = decodePlanSnapshot(extractPlanSnapshotText(result?.data));
    if (!decoded.ok) {
      setErrorMsg(friendlyError(decoded.error));
      setPhase('error');
      return;
    }
    setScan(buildPreview(decoded.data));
    setPhase('preview');
  }, []);

  const reset = useCallback(() => {
    handledRef.current = false;
    setErrorMsg(null);
    setNotice(null);
    setTorch(false);
    setScan(null);
    setAdded(0);
    setUndone(false);
    setMeetingAdded(false);
    setPhase('scanning');
  }, []);

  const onAdd = useCallback(async () => {
    if (!scan) return;
    setNotice(null);
    setPhase('importing');
    try {
      const result = await importScan(scan.snapshot);
      if (!result) {
        setNotice("Your own picks haven't loaded yet. Connect to the internet and try again.");
        setPhase('preview');
        return;
      }
      setScan(result.scan);
      setAdded(result.added);
      // Nothing added: the preview now says why.
      setPhase(result.added > 0 ? 'done' : 'preview');
    } catch (err) {
      setNotice(mapErrorToUserMessage(err, "Couldn't save the picks to this device. Try again."));
      setPhase('preview');
    }
  }, [scan]);

  const onUndo = useCallback(async () => {
    if (!scan) return;
    setNotice(null);
    try {
      await undoScan(scan);
      setUndone(true);
    } catch {
      setNotice("Couldn't undo. Your picks are unchanged from the import.");
    }
  }, [scan]);

  const onAddMeeting = useCallback(async () => {
    if (!scan?.meetingTarget) return;
    setNotice(null);
    try {
      await addMeetingPoint(scan.snapshot, scan.meetingTarget.id);
      setMeetingAdded(true);
    } catch {
      setNotice("Couldn't save the meeting point. Try again.");
    }
  }, [scan]);

  const setById = useMemo(() => new Map(sets.map((x) => [x.id, x])), [sets]);
  const stageNames = useMemo(() => new Map(stages.map((x) => [x.id, x.name])), [stages]);
  const dayByIndex = useMemo(() => {
    const m = new Map<number, FestivalDay>();
    for (const d of days) if (d.dayIndex != null && d.label) m.set(d.dayIndex, d);
    return m;
  }, [days]);

  const onSwitchFestival = useCallback(async () => {
    if (!scan) return;
    setNotice(null);
    try {
      await useFestivalDataStore.getState().selectFestival(scan.snapshot.festivalId);
      setScan(buildPreview(scan.snapshot));
    } catch {
      setNotice("Couldn't switch festival. Try again.");
    }
  }, [scan]);

  // VoiceOver/TalkBack: say what the scan produced, since the screen swaps silently.
  useEffect(() => {
    let msg: string | null = null;
    if (phase === 'preview' && scan) msg = `Picks found for ${scan.snapshot.festivalName}`;
    else if (phase === 'done') msg = `${added} pick${added === 1 ? '' : 's'} added`;
    else if (phase === 'error') msg = errorMsg ?? "Couldn't read that code";
    if (msg) AccessibilityInfo.announceForAccessibility(msg);
  }, [phase, scan, added, errorMsg]);
  useEffect(() => {
    if (meetingAdded) AccessibilityInfo.announceForAccessibility('Meeting point added to your crew');
  }, [meetingAdded]);
  useEffect(() => {
    if (undone) AccessibilityInfo.announceForAccessibility('Undone. Your picks are back to how they were.');
  }, [undone]);
  useEffect(() => {
    if (notice) AccessibilityInfo.announceForAccessibility(notice);
  }, [notice]);

  // Permission still loading.
  if (!permission) {
    return <LoadingState label="Checking camera access" compact />;
  }

  // Permission not granted. Once the OS will no longer prompt, only Settings can fix it.
  if (!permission.granted && !permission.canAskAgain) {
    return (
      <EmptyState
        icon="camera-outline"
        title="Camera access needed"
        message="Camera access is off for Festie. Turn it on in Settings to scan a friend's picks."
        action={{ label: 'Open Settings', onPress: () => void Linking.openSettings() }}
      />
    );
  }

  if (!permission.granted) {
    return (
      <EmptyState
        icon="camera-outline"
        title="Camera access needed"
        message="To scan a friend's picks, Festie needs your camera. Scanning happens on your phone and nothing is uploaded."
        action={{ label: 'Allow camera', onPress: () => void requestPermission() }}
      />
    );
  }

  if (phase === 'error') {
    return (
      <EmptyState
        icon="alert-circle-outline"
        title="Couldn't read that code"
        message={errorMsg ?? "That doesn't look like a Festie code. Make sure you're scanning a picks QR."}
        action={{ label: 'Try again', onPress: reset }}
      />
    );
  }

  if (phase === 'importing') {
    return (
      <View style={styles.screen}>
        <EmptyState icon="download-outline" title="Saving picks…" message="Adding these picks to your device." />
      </View>
    );
  }

  if (phase === 'preview' && scan) {
    const { preview, snapshot, meetingTarget } = scan;
    if (preview.festivalMismatch) {
      return (
        <EmptyState
          icon="alert-circle-outline"
          title="Different festival"
          message={`These picks are for ${snapshot.festivalName}. Switch to it to add its picks.${notice ? ` ${notice}` : ''}`}
          action={{ label: `Switch to ${snapshot.festivalName}`, onPress: () => void onSwitchFestival() }}
          secondaryAction={{ label: 'Not now', onPress: reset }}
        />
      );
    }
    const n = preview.toAdd.length;
    const planB = 'planB' in snapshot ? snapshot.planB : undefined;
    return (
      <ScrollView contentContainerStyle={[styles.doneContent, { paddingBottom: bottomPad }]}>
        <Text accessibilityRole="header" style={styles.doneTitle}>{`A friend's picks for ${snapshot.festivalName}`}</Text>
        <Text style={styles.doneSub}>
          {preview.total === 0
            ? 'No picks in this code'
            : `${preview.total} ${preview.total === 1 ? 'set' : 'sets'} · ${n} you haven't picked`}
        </Text>
        {notice ? <Text style={styles.errorLine}>{notice}</Text> : null}

        {/* Actions sit above the list: a code can hold 50 rows. */}
        {n > 0 ? (
          <Button
            label={`Add ${n} to my picks`}
            onPress={() => void onAdd()}
          />
        ) : preview.total > 0 ? (
          <Text style={styles.honest}>You already have all of these.</Text>
        ) : null}
        {meetingTarget && !meetingAdded ? (
          <Button
            label={`Add meeting point to ${meetingTarget.name}`}
            variant="secondary"
            onPress={() => void onAddMeeting()}
          />
        ) : null}
        {meetingAdded ? <SummaryRow label="Meeting point added to your crew" /> : null}
        <Button label="Not now" variant="ghost" onPress={reset} />

        {snapshot.meetingPoint ? <SummaryRow label={`Meet at ${snapshot.meetingPoint.label}`} /> : null}
        {planB ? <Text style={styles.honest}>{planBLine(planB)}</Text> : null}

        {n > 0 ? (
          <View style={styles.summaryCard}>
            {preview.toAdd.map(({ setId, priority }) => {
              const set = setById.get(setId);
              const wasPicked = preview.previous[setId] !== undefined;
              return (
                <View key={setId} style={styles.summaryRow}>
                  <View style={styles.summaryCol}>
                    <Text style={styles.summaryText}>
                      {set ? <ArtistNameRuns set={set} /> : setId}
                      {wasPicked ? ` (upgrade to ${PRIORITY_LABELS[priority]})` : ''}
                    </Text>
                    <Text style={[styles.summaryText, styles.summaryMuted]}>{setLine(set, dayByIndex, stageNames, priority)}</Text>
                  </View>
                </View>
              );
            })}
          </View>
        ) : null}
      </ScrollView>
    );
  }

  if (phase === 'done' && scan) {
    return (
      <ScrollView contentContainerStyle={[styles.doneContent, { paddingBottom: bottomPad }]}>
        <Ionicons name="checkmark-circle" size={t.iconSize.hero} color={t.colors.accent.aqua} />
        <Text accessibilityRole="header" style={styles.doneTitle}>{`${added} pick${added === 1 ? '' : 's'} added`}</Text>
        <Text style={styles.doneSub}>{scan.snapshot.festivalName}</Text>

        {notice ? <Text style={styles.errorLine}>{notice}</Text> : null}
        {undone ? (
          <Text style={styles.honest}>Undone. Your picks are back to how they were.</Text>
        ) : (
          <Button label="Undo" icon="arrow-undo-outline" variant="secondary" onPress={() => void onUndo()} />
        )}
        {meetingAdded ? <SummaryRow label="Meeting point added to your crew" /> : null}
        <Button label="View my picks" variant="secondary" onPress={() => router.navigate('/(tabs)/picks')} />

        <Text style={styles.honest}>
          Imported as a snapshot from your friend's phone. Queued changes sync when signal returns.
        </Text>

        <Button
          label="Scan another"
          icon="qr-code-outline"
          onPress={reset}
          accessibilityLabel="Scan another picks QR code"
          style={styles.scanAgain}
        />
      </ScrollView>
    );
  }

  // Scanning. Gate the camera callback on render-safe state (`phase`) rather
  // than reading handledRef.current during render (react-hooks/refs). We only
  // reach this branch while phase === 'scanning'; once a code is accepted,
  // handleScanned advances phase and this view unmounts. The ref still guards
  // against the camera firing the callback repeatedly within a single tick.
  const stillScanning = phase === 'scanning';
  return (
    <View style={styles.screen}>
      <CameraView
        style={styles.camera}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={stillScanning ? (e) => handleScanned(e) : undefined}
        accessibilityLabel="QR code scanner"
        accessibilityHint="Point your camera at a Festie picks QR code to scan and import picks. Or use the Link tab to open a friend's link instead."
        enableTorch={torch}
      />
      <View style={styles.overlay} pointerEvents="none">
        <View style={styles.reticle} />
        <Text style={styles.hint}>Point at your friend's picks QR</Text>
      </View>
      <View style={[styles.torchWrap, { bottom: bottomPad }]}>
        <Button
          label={torch ? 'Light off' : 'Light on'}
          icon={torch ? 'flashlight' : 'flashlight-outline'}
          variant="secondary"
          onPress={() => setTorch((v) => !v)}
          accessibilityHint={torch ? 'Turns the flashlight off' : 'Turns the flashlight on'}
        />
      </View>
    </View>
  );
}

/** A line about a meeting point, under its flag. */
function SummaryRow({ label, muted }: { label: string; muted?: boolean }) {
  const t = useTokens();
  const styles = useStyles();
  return (
    <View style={styles.summaryRow}>
      <FestieIcon name="meet" size={t.iconSize.sm} color={muted ? t.colors.text.muted : t.colors.accent.aqua} />
      <Text style={[styles.summaryText, muted && styles.summaryMuted]}>{label}</Text>
    </View>
  );
}

/** Map a codec error code to friendly, non-technical copy. */
function friendlyError(error: string): string {
  if (error === 'unsupported snapshot version') {
    return 'This code was made with a newer version of Festie. Update the app and try again.';
  }
  if (error === 'input exceeds maximum size') {
    return 'That code is too big to be a Festie code — it might be a different kind of QR.';
  }
  return "That doesn't look like a Festie picks QR. Try scanning again.";
}

const useStyles = makeStyles((t) => ({
  screen: {
    flex: 1,
    backgroundColor: t.colors.bg.primary,
  },
  camera: {
    flex: 1,
  },
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: t.spacing[4],
  },
  reticle: {
    width: 240,
    height: 240,
    borderWidth: 3,
    // overlay.hi is rgba(255,255,255,0.95) — near-white, intentional camera
    // contrast; same semantic as onAccent for non-text surfaces (F42).
    borderColor: t.colors.overlay.hi,
    borderRadius: t.radii.default,
    backgroundColor: 'transparent',
  },
  hint: {
    ...typeStyle('label'),
    // onAccent (#fff) gives the text full contrast on the camera feed (F42).
    color: t.colors.text.onAccent,
    // shade[10] = rgba(0,0,0,0.75) — dark-app scrim; matches OfflineBanner
    // shade[9] pattern for camera/overlay surfaces (F42).
    backgroundColor: t.colors.shade[10],
    paddingHorizontal: t.spacing[3],
    paddingVertical: t.spacing[2],
    borderRadius: t.radii.pill,
    overflow: 'hidden',
  },
  doneContent: {
    padding: t.spacing[4],
    gap: t.spacing[3],
    alignItems: 'center',
  },
  doneTitle: {
    ...typeStyle('title'),
    color: t.colors.text.primary,
  },
  doneSub: {
    ...typeStyle('body'),
    color: t.colors.text.secondary,
  },
  summaryCard: {
    width: '100%',
    borderRadius: t.radii.default,
    borderWidth: 1,
    borderColor: t.colors.border.default,
    backgroundColor: t.colors.bg.secondary,
    padding: t.spacing[4],
    gap: t.spacing[2],
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing[2],
  },
  summaryCol: {
    flex: 1,
    gap: t.spacing[1],
  },
  errorLine: {
    ...typeStyle('caption'),
    color: t.colors.text.danger,
    textAlign: 'center',
  },
  torchWrap: {
    position: 'absolute',
    bottom: t.spacing[6],
    alignSelf: 'center',
  },
  summaryText: {
    ...typeStyle('body'),
    color: t.colors.text.primary,
    flexShrink: 1,
  },
  summaryMuted: {
    color: t.colors.text.muted,
  },
  honest: {
    ...typeStyle('caption'),
    color: t.colors.text.muted,
    textAlign: 'center',
  },
  // CTA layout only — fill/ink/radius live in components/Button (F8).
  scanAgain: {
    paddingHorizontal: t.spacing[5],
    marginTop: t.spacing[2],
  },
}));
