import { describe, expect, it } from 'vitest';
import { read } from './read-source';


describe('T26 mobile meeting points', () => {
  it('registers the meeting-point sheet as a formSheet', () => {
    const src = read('app/_layout.tsx');
    expect(src).toContain('name="meeting-point-new"');
    expect(src).toContain("presentation: 'formSheet'");
  });
  it('opens the sheet from the map instead of the crew tab', () => {
    const src = read('app/(tabs)/map.tsx');
    expect(src).toContain("'/meeting-point-new'");
    expect(src).not.toContain('mpLat');
  });
  it('waits for the crew store instead of bouncing back from the sheet', () => {
    const src = read('app/meeting-point-new.tsx');
    expect(src).toContain('useActiveCrew(');
    expect(src).toContain('isCrewOwner(');
    expect(src).not.toContain('useEffect');
  });
  it('labels the map button "Add meeting point"', () => {
    const src = read('components/OfflineMap.tsx');
    expect(src).toContain("'Add meeting point'");
    expect(src).not.toContain("'Drop pin'");
  });
  it('uses the shared split and directions helpers', () => {
    const src = read('components/CrewMeetingPoints.tsx');
    expect(src).toContain('splitMeetingPoints(');
    expect(src).toContain('meetingPointDirectionsUrl(');
    expect(src).toContain('formOnly');
  });
});

describe('meeting point sign', () => {
  it.each(['components/OfflineMap.tsx', 'app/compass.tsx', 'components/guide/WhereToSheet.tsx', 'components/guide/GuidePictures.tsx', 'components/SmsHandoff.tsx'])('%s draws no pin for a meeting point', (file) => {
    expect(read(file)).not.toMatch(/['"]location(-outline)?['"]/);
  });
  it('draws the meeting flag in the map rows, the empty state, the add button and the "Where to?" list', () => {
    expect(read('components/OfflineMap.tsx').match(/<FestieIcon\s+name="meet"/g)).toHaveLength(4);
    // The list draws the disc of the guide, and guide-where-to.test.tsx holds that a meeting point gets it.
    expect(read('components/guide/WhereToSheet.tsx')).toContain('<GuideDisc mark={place}');
    expect(read('components/guide/GuidePictures.tsx')).toContain("if (kind === 'meeting-point') return { paths: FESTIE_ICONS.meet.line");
  });
  it('draws added and changed events solid, and removed events as a muted line', () => {
    const feed = read('components/CrewActivity.tsx');
    expect(feed).toContain("color={it.type === 'meeting-point-removed' ? t.colors.text.muted : t.colors.text.secondary}");
    expect(feed).toContain("solid={it.type !== 'meeting-point-removed'}");
  });
});
