import { describe, expect, it } from 'vitest';
import { read } from './read-source';

const crew = read('app/(tabs)/crew.tsx');

describe('T26 mobile crew layout', () => {
  it('drops the Find "Share plan" row but keeps the Plan one', () => {
    expect(crew).not.toContain('testID="crew-action-share-plan"');
    expect(crew).toContain('crew-action-share-plan-planning');
  });

  it('the row with the crew tabs and SOS stands after the tab body in flow, and no list pads for it', () => {
    expect(crew).toMatch(
      /<CrewMoneyTab[^>]*\/>\s*\)\}\s*\{\/\*[^*]*\*\/\}\s*<SosControl docked crewId=\{crew\.id\}>\s*<CrewTabBar\s+activeTab=\{crewTab\}[\s\S]{0,250}?\/>\s*<\/SosControl>\s*<\/View>/,
    );
    expect(crew.match(/<CrewTabBar\s/g)).toHaveLength(1);
    expect(crew).not.toContain('SOS_CONTROL_CLEARANCE');
    expect(crew).toContain('const listBottomPad = useListBottomInset({ includeSafeArea: false });');
    expect(crew.match(/\{ paddingBottom: listBottomPad \}/g)).toHaveLength(3);
  });

  it('the loading skeleton holds the tabs place in the docked row, not at the top', () => {
    const loading = read('components/crew/CrewLoadingState.tsx');
    const row = loading.indexOf('<SosControl docked crewId={null}>');
    expect(row).toBeGreaterThan(loading.indexOf('<Skeleton height={96} card />'));
    expect(loading.match(/<Skeleton height=\{44\}/g)).toHaveLength(1);
    expect(loading.indexOf('<Skeleton height={44}')).toBeGreaterThan(row);
    // The body takes the slack, so the row stands at the bottom.
    expect(loading).toContain('style={[styles.crewChrome, styles.flex1, tabletInset]}');
  });

  it('no longer reads map-pin params', () => {
    expect(crew).not.toContain('mpLat');
  });

  it('orders Home Base, meeting points, then status in Find', () => {
    const find = read('components/crew/CrewFindTab.tsx');
    const home = find.indexOf('<CrewHomeBase');
    const points = find.indexOf('<CrewMeetingPoints');
    const status = find.indexOf('<CrewStatus');
    expect(home).toBeGreaterThan(-1);
    expect(home).toBeLessThan(points);
    expect(points).toBeLessThan(status);
  });

  it('has the three Plan sections', () => {
    const plan = read('components/crew/CrewPlanTab.tsx');
    for (const section of ['<CrewPolls', '<CrewPacking', '<CrewRides']) expect(plan).toContain(section);
  });

  it('Now & Next shows the wrap-up card after the festival', () => {
    const fm = read('app/festival-mode.tsx');
    expect(fm).toContain('CrewWrapUp');
    expect(fm).toContain("phase === 'after'");
  });
});
