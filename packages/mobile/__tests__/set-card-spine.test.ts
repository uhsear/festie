// Source-level guards for DP-35: time leads the card, the stage is a rail plus a primary-text name,
// and one compact pick control replaces the three equal pills. Mobile vitest has no RN renderer.
import { read } from './read-source';

const card = read('components/SetCardMobile.tsx');
const at = (needle: string) => card.indexOf(needle);

describe('DP-35 set card spine (source-level guards)', () => {
  it('renders the time before the stage name and the artist name', () => {
    expect(at('styles.time,')).toBeGreaterThan(-1);
    expect(at('styles.time,')).toBeLessThan(at('styles.stageText,'));
    expect(at('styles.stageText,')).toBeLessThan(at('styles.artist,'));
  });

  it('sets the time in a quiet tabular label and leaves the title style to the artist', () => {
    expect(card).toMatch(/\n {2}time: \{\s*\.\.\.typeStyle\('label', 600, \{ tabular: true \}\),\s*color: t\.colors\.text\.secondary/);
    expect(card).toMatch(/\n {2}artist: \{\s*\.\.\.typeStyle\('title'\)/);
    expect(card.match(/typeStyle\('title'/g)).toHaveLength(1);
  });

  it('stretches the time row and the name, so a stale text measure cannot cut them', () => {
    expect(card).toMatch(/timeRow: \{\s*alignSelf: 'stretch'/);
    expect(card).toMatch(/\n {2}artist: \{[^}]*alignSelf: 'stretch'/);
    expect(card).toContain("{timeLabel + '\\u00A0'}");
  });

  it('colours the rail from the stage and keeps the stage name in primary text', () => {
    expect(card).toContain('styles.rail');
    expect(card).toMatch(/stageText: \{\s*\.\.\.typeStyle\('caption', 600\),\s*color: t\.colors\.text\.primary/);
    expect(card).not.toContain('stagePill');
    expect(card).not.toContain('ensureWhiteContrast');
  });

  it('draws the rail and its gutter only for a card with a stage', () => {
    expect(card).toMatch(/\{stageName \? \(\s*<View style=\{\[styles\.rail,/);
    expect(card).toContain('stageName ? styles.cardRail : null');
    expect(card).toMatch(/cardRail: \{[^}]*paddingLeft: t\.spacing\[4\] \+ RAIL_WIDTH/);
  });

  it('shows one pick control that expands the trio on tap and collapses after a pick', () => {
    expect(card).toContain('<PickControl');
    expect(card).toContain('accessibilityState={{ expanded: false }}');
    expect(card).toContain('setExpanded(false)');
    expect(card).toContain('`Pick ${artistName}`');
  });

  it('keeps one node per option, so the tapped button becomes the pill, and animates only a touched card', () => {
    expect(card).toContain('const options = expanded ? PRIORITY_BUTTONS : chosen ? [chosen] : [];');
    expect(card).toContain('if (!touched) return pill;');
    expect(card).toContain('pickTouched && !unscheduled ? SlideBeside : Fragment');
  });

  it('shows the clock for a queued pick only, so an online save swaps no icon', () => {
    expect(card.match(/'time-outline'/g)).toHaveLength(2);
    expect(card.match(/pending === 'queued' \? 'time-outline'/g)).toHaveLength(2);
  });

  it('shows nothing when read-only without a pick, and a plain label with one', () => {
    expect(card).toContain('if (readOnly && !chosen) return null;');
    expect(card).toMatch(/if \(readOnly\) \{\s*return \(\s*<View style=\{pillStyle\} accessible accessibilityRole="text"/);
    expect(card).toContain('const showPick = !readOnly || !!myPick;');
    expect(card).toContain('{showPick || canListen || hasFriends ? (');
  });

  it('keeps the crew at the right edge and Listen straight after the pick', () => {
    expect(card).not.toContain("justifyContent: 'space-between'");
    expect(card).toMatch(/crewCluster: \{[^}]*marginLeft: 'auto'/);
    expect(at('<PickControl artistName')).toBeLessThan(at('styles.listenButton'));
    expect(at('styles.listenButton')).toBeLessThan(at('<CrewCluster'));
  });

  it('puts Listen and the crew beside the name only on a card with no pick control', () => {
    const [, rule] = /const oneRow = (.*);/.exec(card)!;
    const oneRow = new Function('showPick', 'canListen', 'hasFriends', `return ${rule}`);
    expect(oneRow(false, true, false)).toBe(true);
    expect(oneRow(false, false, true)).toBe(true);
    // Nothing to put beside the name, or the pick pill needs its own row to open.
    expect(oneRow(false, false, false)).toBe(false);
    expect(oneRow(true, true, true)).toBe(false);
    for (const style of ['cardUnscheduled', 'bodyUnscheduled', 'footerUnscheduled']) {
      expect(card).toMatch(new RegExp(`unscheduled \\|\\| oneRow\\)? (&&|\\?) styles\\.${style}`));
    }
  });

  it('marks the crew avatars with the icon Timeline and Grid use, and drops it while the pick options need the width', () => {
    const cluster = card.slice(at('function CrewCluster('));
    expect(cluster).toMatch(/\{showIcon \? <Ionicons name="people"[^>]*\/> : null\}\s*\{visible\.map/);
    expect(card).toContain('showIcon={!pickOpen}');
    expect(card).toContain('onExpandedChange={setPickOpen}');
    expect(card).toMatch(/const open = \(\) => \{\s*onExpandedChange\?\.\(true\);/);
    expect(card).toMatch(/setExpanded\(false\);\s*onExpandedChange\?\.\(false\);/);
  });
});
