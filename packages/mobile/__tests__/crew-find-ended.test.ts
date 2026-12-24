// Source-level guards for the Find tab of an archived festival (no RN renderer in mobile vitest).
import { describe, expect, it } from 'vitest';
import { read } from './read-source';

const find = read('components/crew/CrewFindTab.tsx');
const photos = read('components/CrewPhotoLink.tsx');
const points = read('components/CrewMeetingPoints.tsx');
const activity = read('components/CrewActivity.tsx');

describe('crew Find tab after the festival', () => {
  it('hides live location when read-only, but never while this phone shares with this crew', () => {
    expect(find).toContain('useLiveLocationStore((s) => s.shareIntent?.crewId === crew.id)');
    const gate = find.indexOf('{!readOnly || sharingHere ? (');
    expect(gate).toBeGreaterThan(-1);
    expect(find.indexOf('<SectionLabel>Live location</SectionLabel>')).toBeGreaterThan(gate);
    expect(find.indexOf('<CrewLiveLocation')).toBeGreaterThan(gate);
  });

  it('keeps the SOS card, the faces row and Beacon outside every read-only check', () => {
    for (const line of ['<CrewSos crewId={crew.id} currentUserId={user.id} />', '<CrewFacesRow />', '<BeaconRow />']) {
      expect(find).toContain(`\n      ${line}\n`);
    }
  });

  it('shows a read-only album as Open only, and nothing without an album', () => {
    expect(find).toMatch(/<CrewPhotoLink[^>]*readOnly=\{readOnly\}/);
    expect(photos).toContain('if (editing && !readOnly) {');
    expect(photos).toContain('if (readOnly) return null;');
    const pencil = photos.indexOf('accessibilityLabel="Edit crew photo album link"');
    const open = photos.indexOf('accessibilityLabel="Open crew photo album"');
    expect(open).toBeGreaterThan(-1);
    expect(photos.lastIndexOf('{readOnly ? null : (', pencil)).toBeGreaterThan(open);
  });

  it('drops the meeting points section only once the past points loaded and there are none', () => {
    expect(points).toContain("readOnly && !formOnly && status === 'loaded' && pastLoaded && !pastFailed");
    expect(points).toContain('if (nothingToShow) return null;');
    expect(find).toContain('{pointsEmpty && !crew.homeBaseLocation ? null : <SectionLabel>Meeting points</SectionLabel>}');
  });
});

describe('crew activity lines', () => {
  it('are flat rows with a divider, not cards', () => {
    const row = activity.slice(activity.indexOf('  row: {'), activity.indexOf('  info: {'));
    expect(row).toContain('borderBottomWidth: StyleSheet.hairlineWidth');
    expect(row).not.toMatch(/backgroundColor|borderRadius|borderWidth:|paddingHorizontal/);
    expect(activity).not.toContain('<Skeleton card');
  });
});
