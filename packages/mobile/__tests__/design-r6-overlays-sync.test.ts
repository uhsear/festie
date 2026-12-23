import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { buildOfflineSteps, offlineChipState, summarizeOffline } from '@festie/shared/utils';

const read = (rel: string) => readFileSync(join(__dirname, '..', rel), 'utf8').split(String.fromCharCode(13)).join('');

describe('design sweep r6: overlays and sync controls', () => {
  it('pauses a plain toast while it is held and gives its presses Android ripple', () => {
    const src = read('components/Toaster.tsx');
    expect(src).toContain('onPressIn={holdToast}');
    expect(src).toContain('onPressOut={releaseToast}');
    expect(src).toContain('if (hasUndo || passive');
    expect(src.match(/android_ripple=/g)).toHaveLength(2);
  });

  it('blocks the offline chip while offline, as web does', () => {
    const src = read('components/OfflineStatusChip.tsx');
    expect(src).toContain('offlineChipState(summary, { offline: offlineMode, isDownloading, hasMap })');
    expect(src).toContain('disabled={busy || blocked}');
    expect(src).not.toContain('TouchableOpacity');
    // The rule itself; offline-chip-no-map.test.ts checks what the chip then shows.
    const unsaved = summarizeOffline(buildOfflineSteps(undefined, { hasCrew: true, map: null }), 'live');
    const state = (isDownloading: boolean) => offlineChipState(unsaved, { offline: true, isDownloading, hasMap: true });
    expect(state(false)).toEqual({ label: 'Connect to download', busy: false, blocked: true });
    expect(state(true)).toMatchObject({ busy: true, blocked: false });
  });

  it('blocks Dismiss all while a retry runs and does not re-queue a dismissed row', () => {
    const src = read('components/OfflineBanner.tsx');
    expect(src).toContain('onPress={confirmDismissAll}\n            disabled={retrying}');
    expect(src).toContain('failedSync.some((f) => f.clientId === item.clientId)');
  });

  it('announces the recovery once, through the toast', () => {
    expect(read('components/OfflineBanner.tsx')).not.toContain('announceForAccessibility(offlineQueue.SYNC_RECOVERED_COPY)');
  });

  it('blocks Create on an archived festival through the shared decision', () => {
    const src = read('components/CreateCrewForm.tsx');
    expect(src).toContain('canCreateCrew(chosen, cap, trimmed)');
    expect(src).toContain('ARCHIVE_COPY.readOnly');
  });

  it('uses AppPressable for the picks refresh-error Dismiss', () => {
    const src = read('app/(tabs)/picks.tsx');
    expect(src).toContain('<AppPressable\n          onPress={() => setDismissedError(error)}');
  });
});
