// Source-level guards for the T49 mobile map entry (no RN renderer in mobile vitest).
import { describe, expect, it } from 'vitest';
import { read } from './read-source';


describe('T49 mobile map entry', () => {
  it('map tab focuses a stage and gates "Set as meeting point" on crew layers', () => {
    const src = read('app/(tabs)/map.tsx');
    expect(src).toContain('focusStage');
    expect(src).toContain('onSetMeetingPoint={canAddPoint ?');
  });
  it('offers no map edit without crew layers or on a past festival', () => {
    const src = read('app/(tabs)/map.tsx');
    expect(src).toContain('const ended = useFestivalEnded(mapCrew);');
    expect(src).toContain('const canAddPoint = crewLayers && !ended;');
    expect(src).toContain('onMapPress={canAddPoint ? handleMapPress : undefined}');
  });
  it('gives the compass no meeting points on a past festival', () => {
    const src = read('app/(tabs)/map.tsx');
    expect(src).toContain('meetingPoints: readOnly ? [] : (meetingPoints ?? []),');
    expect(src).toContain('const compassButton = hasCompassTarget ? (');
  });
  it('opens the crew of the selected festival only while the tab is focused', () => {
    expect(read('app/(tabs)/map.tsx')).toContain('useMapCrew(useIsFocused())');
  });
  it('meeting-point-new reads the prefill params', () => {
    expect(read('app/meeting-point-new.tsx')).toContain('stageReference');
  });
  it('the create form prefills the label', () => {
    expect(read('components/CrewMeetingPoints.tsx')).toContain("prefillCoords.label ?? ''");
  });
});
