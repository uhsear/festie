import { describe, it, expect } from 'vitest';
import { read } from './read-source';


// A renamed marker must fail the test, not widen the slice to the whole file.
function between(src: string, from: string, to: string): string {
  const start = src.indexOf(from);
  const end = src.indexOf(to);
  expect(start, `marker not found: ${from}`).toBeGreaterThanOrEqual(0);
  expect(end, `marker not found: ${to}`).toBeGreaterThan(start);
  return src.slice(start, end);
}

describe('Map tab SOS FAB and empty states', () => {
  const map = read('app/(tabs)/map.tsx');
  const hook = read('hooks/useSosRaise.ts');

  it('mounts the one SosControl, which disables and spins while raising and hides for your own SOS', () => {
    const control = read('components/SosControl.tsx');
    expect(map).toContain('<SosControl');
    expect(map).not.toContain('useSosRaise');
    expect(control).toContain('const { confirmRaise, raising } = useSosRaise');
    expect(control).toContain('disabled={raising}');
    expect(control).toContain('<ActivityIndicator');
    expect(control).toContain('crewSos.some((e) => e.userId === userId)');
  });

  it('guards a double raise with a ref and confirms a sent SOS with a toast', () => {
    expect(hook).toContain('inFlight.current');
    expect(hook).toContain("showToast('SOS sent. Adding your location…', { kind: 'success' })");
    expect(hook).toContain('SOS sent without your location');
    expect(hook).toContain("'SOS not sent'");
  });

  it('branches the no-festival state on load state, like the grid', () => {
    expect(map).toContain('festivalLoadState({ currentFestival, festivals');
    expect(map).toContain('COPY.festivalLoad.errorTitle');
    expect(map).toContain('<LoadingState />');
    expect(map).toContain('label: COPY.festivalLoad.noneCta');
  });
});

describe('OfflineMap location, stale fix and fallback rows', () => {
  const src = read('components/OfflineMap.tsx');

  it('drops the stale fix and the blue dot when the tab loses focus', () => {
    const cleanup = between(src, 'useFocusEffect(', '// Frame a point.');
    expect(cleanup).toContain('setSelfCoord(null)');
    // Nothing is left running to finish a pending Find me or Nearest tap.
    expect(cleanup).toContain('setPendingRecenter(false)');
    expect(cleanup).toContain('setPendingNearest(null)');
    expect(cleanup).toContain('setFarNoticeM(null)');
    expect(src).toContain('window.__festieSetSelf && window.__festieSetSelf(null); true;');
  });

  it('offers Open Settings and Try again after a denial', () => {
    expect(src).toContain("geoState === 'denied' ? (");
    const denied = between(src, "geoState === 'denied' ? (", "geoState === 'unavailable' ? (");
    expect(denied).toContain('LIVE_SHARE_COPY.openSettings');
    expect(denied).toContain('COMPASS_COPY.turnOnLocation');
    expect(denied).toContain('onPress={openLocationSettings}');
    expect(denied).toContain('label={MAP_COPY.tryAgain}');
    expect(src).toContain("geoState === 'unavailable' ? (");
  });

  it('seeds Find me from a last-known fix and cancels a start that outlives the tab', () => {
    const start = between(src, 'const enableLocation = useCallback', 'const retryLocation');
    expect(start).toContain('Location.getLastKnownPositionAsync({ maxAge: RECENT_FIX_MS })');
    expect(start).toContain('Location.hasServicesEnabledAsync()');
    expect(start).toContain('focusedRef.current');
    expect(start).toContain('sub.remove()');
  });

  it('says how far a far fix is, and leaves Show festival to its own button', () => {
    expect(src).toContain('farNoticeDistanceM(fix, camera, fix.accuracyM)');
    expect(src).toContain('farNoticeDistanceM(selfCoord, camera, selfCoord.accuracyM)');
    expect(src).toContain('farFromFestivalCopy(farNoticeM ?? 0, festival?.name)');
    // The far fix already shows the festival (map-pending-fix.test.ts), so the notice needs no button.
    expect(src).not.toContain(' label={MAP_COPY.showFestival}');
    expect(src).toContain('accessibilityLabel={MAP_COPY.showFestival}');
  });

  it('draws the blue dot above the stage and amenity markers', () => {
    expect(read('lib/mapDocument.ts')).toMatch(/\.festie-self \{[^}]*z-index: 5;/);
  });

  it('points both navigate arrows with the shared glyph offset', () => {
    expect(read('components/OfflineMap.tsx')).toContain('NAVIGATE_GLYPH_OFFSET_DEG');
    expect(read('components/MeetingPointCompass.tsx')).toContain('NAVIGATE_GLYPH_OFFSET_DEG');
  });

  it('opens the offline compass from fallback SOS, peer and meeting-point rows', () => {
    const list = between(src, 'const renderRow', "case 'uncoorded'");
    expect(list).toContain('compassHref(s.username');
    expect(list).toContain("peerCompassHref(p.id.slice('peer:'.length))");
    expect(list).toContain('compassHref(pin.label');
    expect(list).toContain('accessibilityHint={MAP_COPY.pointMeThere}');
    expect(list).toContain('accessibilityHint={sosHasFix(s) ? MAP_COPY.pointMeThere : undefined}');
    expect(list).toContain('FIND_FRIEND_COPY.openCompassA11y(p.label)');
    expect(list).not.toContain('accessibilityRole="text"');
  });
});

describe('Compass states', () => {
  const src = read('components/MeetingPointCompass.tsx');
  const noSensor = between(src, "phase === 'no-sensor'", "phase === 'init' ||");

  it('denied card has Open Settings and Try again', () => {
    const denied = between(src, "phase === 'denied'", "phase === 'no-fix'");
    expect(denied).toContain('LIVE_SHARE_COPY.openSettings');
    expect(denied).toContain('openLocationSettings');
    expect(src).toContain('void Linking.openSettings()');
    expect(denied).toContain('setRetry((n) => n + 1)');
  });

  it('no-sensor card never prints a dash distance and keeps ETA, note and age', () => {
    expect(noSensor).toContain('Number.isFinite(distanceM)');
    expect(noSensor).toContain('COMPASS_COPY.gettingBearings');
    expect(noSensor).toContain('FIND_FRIEND_COPY.walkEta(p.etaLabel)');
    expect(noSensor).toContain('{note ?? COMPASS_COPY.defaultNote}');
    expect(noSensor).toContain('{subNote}');
  });

  it('explicit-coordinate targets keep the name of the link, and nothing calls them "a point you saved"', () => {
    expect(read('lib/guidePlaces.ts')).toContain("{ key: POINT_KEY, kind: 'meeting-point', name: start.name, coord: start.coord }");
    for (const file of ['app/compass.tsx', 'components/guide/GuideView.tsx', 'components/guide/GuidePanel.tsx', 'hooks/useGuide.ts']) {
      expect(read(file)).not.toMatch(/you saved|defaultNote/);
    }
  });
});

describe('SOS surfaces', () => {
  const map = read('app/(tabs)/map.tsx');
  it('CrewSos opens the guide by person, so it follows the live list and says when the SOS ended', () => {
    expect(read('components/CrewSos.tsx')).toContain('router.push(guideHref(`sos:${sos.userId}`))');
    expect(read('hooks/useGuide.ts')).toContain('const sos = useActiveSos();');
    const places = read('lib/guidePlaces.ts');
    expect(places).toContain("key.startsWith('sos:') && world.sos.some((s) => s.userId === id)");
    expect(places).toContain("return stillThere ? 'no-position' : 'ended';");
    expect(read('lib/guideWalk.ts')).toContain("{ state: 'gone', kind, name, onlyPosition: lost === 'no-position' }");
  });

  it('SosBanner routes through sosBannerHref and labels the destination', () => {
    const src = read('components/SosBanner.tsx');
    expect(src).toContain('sosBannerHref(entries, selfId)');
    expect(src).toContain('guide ? `${GUIDE_BUTTON.guide} to them` :');
  });

  it('a second tap on SosBanner opens no second guide for the same SOS', () => {
    expect(read('components/SosBanner.tsx')).toContain(
      '? openSos({ push: router.navigate, dismissTo: router.dismissTo }, { ...guide, params: { ...guide.params, at: String(Date.now()) } })',
    );
  });

  it('SosBanner offers the raiser their own SOS to clear, not to find themselves', () => {
    const src = read('components/SosBanner.tsx');
    expect(src).toContain('own ? ACTIVE_SOS_COPY.ownHint :');
    expect(src).toContain("{own ? ACTIVE_SOS_COPY.ownAction : guide ? GUIDE_BUTTON.guide : 'Open Crew'}");
  });

  it("says when a crewmate's SOS has no location, also under a typed message", () => {
    const src = read('components/CrewSos.tsx');
    expect(src).toContain(': ACTIVE_SOS_COPY.noLocation}');
    expect(src).toContain('sos.message && !isMine && !target ? <Text style={styles.bannerBody}>{ACTIVE_SOS_COPY.noLocation}</Text>');
  });

  it('CrewActivity offers Show on map only for an SOS that has a position', () => {
    expect(read('components/CrewActivity.tsx')).toContain('sosEntries.filter((e) => e.position)');
  });

  it('the map drops a meeting point that is over', () => {
    expect(map).toContain('splitMeetingPoints(meetingPoints ?? [], [], now).current');
    expect(map).toContain('meetingPoints={crewLayers ? currentPoints : []}');
  });
});

describe('Live share and meeting point form', () => {
  it('disables the live-share switch in low power and offers to turn it off', () => {
    const src = read('components/CrewLiveLocation.tsx');
    expect(src).toContain('useFestivalModeStore((s) => s.lowPowerMode)');
    expect(src).toContain('disabled={busy || lowPowerMode}');
    expect(src).toContain('LOW_POWER_COPY.livePaused');
    expect(src).toContain('setLowPowerMode(false)');
  });

  it('toasts a failed standalone meeting-point save and labels Save correctly', () => {
    const src = read('components/CrewMeetingPoints.tsx');
    expect(src).toContain('if (formOnly) {');
    expect(src).toContain("Couldn't save the meeting point. Try again.");
    expect(src).toContain("editingId ? 'Save meeting point' : 'Add meeting point'");
  });
});
