// Source-level guards for the T49 mobile map entry (no RN renderer in mobile vitest).
import { describe, expect, it } from 'vitest';
import { mapDockInput } from '@festie/shared/test-fixtures/mapDockInput';
import { buildMapDock } from '@festie/shared/utils/mapDock';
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
  // The way to a place now starts in the dock, so the header has no compass button.
  it('leads to a meeting point during the festival, and to none on a past festival', () => {
    const input = mapDockInput();
    const open = (archivedAt?: string) => {
      const { marks, view } = buildMapDock({ ...input, festival: { ...input.festival, archivedAt }, view: { kind: 'meet', id: input.meetingPoints[0]!.id } });
      return [marks.meets.length, view.kind];
    };
    expect(open()).toEqual([2, 'meet']);
    expect(open('2026-08-01')).toEqual([0, 'rest']);
    expect(read('app/(tabs)/map.tsx')).not.toContain('compassButton');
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
