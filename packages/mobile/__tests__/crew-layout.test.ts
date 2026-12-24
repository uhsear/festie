import { describe, expect, it, vi } from 'vitest';
import { read } from './read-source';
import CrewColumns from '../components/crew/CrewColumns';
// The window hook is mocked to a plain function, so it is called here under a name without `use`.
import { usePaneWidth as paneWidthNow } from '../lib/columns';

const win = vi.hoisted(() => ({ width: 0, fontScale: 1 }));
vi.mock('react-native', () => ({ View: 'View', useWindowDimensions: () => win }));
vi.mock('../hooks/useTokens', () => ({ MAX_FONT_SCALE: 1.4 }));
vi.mock('../components/crew/styles', () => ({
  useStyles: () => ({ column: 'column', columnSplit: 'split', columnsRow: 'row' }),
}));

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
    expect(loading).toContain('style={[styles.crewChrome, styles.flex1]}');
  });

  it('splits a tab into two columns from an unfolded phone up, and stays one column at large text', () => {
    const widths = [320, 360, 411, 599, 673, 800, 1280];
    const panes = (fontScale: number) =>
      widths.map((width) => {
        Object.assign(win, { width, fontScale });
        return paneWidthNow();
      });
    expect(panes(1)).toEqual([null, null, null, null, 312.5, 376, 616]);
    expect(panes(1.4)).toEqual([null, null, null, null, null, null, 616]);
  });

  it('keeps one tree in both shapes, so an unfold does not remount an open form', () => {
    type Box = { type: unknown; props: { style: unknown[]; children: Box[] } };
    const columnsAt = (width: number, right: string | null = 'right') => {
      Object.assign(win, { width, fontScale: 1 });
      return CrewColumns({ left: 'left', right }) as unknown as Box;
    };
    const [narrow, wide] = [columnsAt(411), columnsAt(673)];
    for (const tree of [narrow, wide]) {
      expect(tree.type).toBe('View');
      expect(tree.props.children.map((c) => [c.type, c.props.children])).toEqual([['View', 'left'], ['View', 'right']]);
    }
    expect(narrow.props.style).toEqual(['column', false]);
    expect(wide.props.style).toEqual(['column', 'row']);
    expect(wide.props.children[1]!.props.style).toEqual(['column', 'split']);
    // An ended festival can leave one side empty: the other then takes the full width.
    expect(columnsAt(673, null).props.style).toEqual(['column', false]);
    expect(columnsAt(673, null).props.children[1]).toBeNull();
  });

  it('puts every tab in the two columns, with SOS alerts, faces and the invite card above them on Find', () => {
    for (const file of ['crew/CrewFindTab', 'crew/CrewPlanTab', 'crew/CrewMembersTab', 'CrewExpenses']) {
      expect(read(`components/${file}.tsx`).match(/<CrewColumns\b/g), file).toHaveLength(1);
    }
    const find = read('components/crew/CrewFindTab.tsx');
    const [left, right] = [find.indexOf('const left = ('), find.indexOf('const right = (')];
    for (const above of ['<CrewSos', '<CrewFacesRow', '{inviteCard}']) expect(find.indexOf(above)).toBeLessThan(left);
    expect(find.indexOf('<CrewLiveLocation')).toBeGreaterThan(left);
    expect(find.indexOf('<CrewMeetingPoints\n')).toBeLessThan(right);
    expect(find.indexOf('<CrewCheckIn')).toBeGreaterThan(right);
    expect(find).toMatch(/\{above\}\s*<CrewColumns left=\{left\} right=\{right\} \/>/);
  });

  it('no longer reads map-pin params', () => {
    expect(crew).not.toContain('mpLat');
  });

  it('orders Find by where people are: live location, Beacon, status, meeting points, then the timer', () => {
    const find = read('components/crew/CrewFindTab.tsx');
    const order = [
      '{inviteCard}\n',
      '<CrewLiveLocation',
      '<BeaconRow',
      '<CrewStatus',
      '<CrewMeetingPoints\n',
      '<CrewCheckIn',
      '<CrewPhotoLink',
      '<CrewActivity',
    ].map((part) => find.indexOf(part));
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('puts a set Home Base above the meeting points and the offer to set one below them', () => {
    const find = read('components/crew/CrewFindTab.tsx');
    const card = find.indexOf('{crew.homeBaseLocation ? homeBase : null}');
    const offer = find.indexOf('{crew.homeBaseLocation ? null : homeBase}');
    const points = find.indexOf('<CrewMeetingPoints\n');
    expect(card).toBeGreaterThan(find.indexOf('<CrewStatus'));
    expect(card).toBeLessThan(points);
    expect(offer).toBeGreaterThan(points);
    expect(find.match(/<CrewHomeBase\b/g)).toHaveLength(1);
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
