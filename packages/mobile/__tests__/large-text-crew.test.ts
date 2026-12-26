import { describe, expect, it } from 'vitest';
import { typeRoles } from '@festie/shared/tokens';
import { read } from './read-source';


describe('T10 crew large-text guards', () => {
  it('CrewStatus has the one-sentence banner and a wrapping empty line', () => {
    const src = read('components/CrewStatus.tsx');
    expect(src).toContain('CREW_STATUS_HONESTY');
    expect(src).not.toContain('not live tracking');
    expect(src).not.toContain('<Text style={styles.emptyText} numberOfLines={1}>');
    expect(src).toContain('<Text style={styles.emptyText}>');
  });

  it('CrewSos has no raise button: the one SosControl raises', () => {
    const src = read('components/CrewSos.tsx');
    expect(src).not.toContain('useSosRaise');
    expect(src).not.toContain('Alerts your whole crew');
  });

  it('CrewTabBar shows labels and no icons at every text size and keeps a11y and testID', () => {
    const src = read('components/CrewTabBar.tsx');
    expect(src).not.toContain('Ionicons');
    expect(src).not.toMatch(/largeText/i);
    // Straight after the comment: a condition around the label would stand between them.
    expect(src).toMatch(/\*\/\}\s*<Text\s+style=\{\[styles\.label, active && styles\.labelActive\]\}/);
    expect(src).toContain('accessibilityLabel=');
    expect(src).toContain('testID={`crew-tab-${tab.key}`}');
  });

  it('crew.tsx wraps the invite buttons and keeps their testIDs', () => {
    const src = read('app/(tabs)/crew.tsx');
    expect(src).toContain('inviteActions');
    expect(src).toContain('crew-action-share-invite');
    expect(src).toContain('crew-action-regenerate-invite');
    expect(src).toContain('useLargeText()');
  });

  it.each([
    ['CrewInviteCard', 1],
    ['CrewMembersTab', 3],
  ])('%s stacks each button pair at large text and caps its labels', (name, pairs) => {
    const src = read(`components/crew/${name}.tsx`);
    // In a column flex: 1 has a zero basis and collapses the button.
    const row = /<View style=\{\[styles\.forceAddRow, largeText && styles\.buttonsStacked\]\}>([\s\S]*?)<\/View>/g;
    const rows = [...src.matchAll(row)].map(([, buttons]) => buttons!);
    expect(rows).toHaveLength(pairs);
    for (const buttons of rows) {
      expect(buttons.match(/style=\{!largeText && styles\.flexButton\}/g)).toHaveLength(2);
      expect(buttons.match(/maxFontSizeMultiplier=\{MAX_FONT_SCALE\}/g)).toHaveLength(2);
    }
    expect(src).not.toContain('style={styles.forceAddRow}');
  });

  it('lets wrapping card titles grow with the text under them', () => {
    const card = read('components/crew/CrewInviteCard.tsx');
    expect(card).toContain('<Text style={styles.inviteCardTitle}>');
    expect(card).toContain('<Text style={styles.inviteCardBody}>');
    expect(read('components/CrewMyDays.tsx')).toContain('<Text style={styles.title} accessibilityRole="header">');
  });

  it('gives the two lines of a crew switcher row room above and below', () => {
    expect(read('components/CrewSwitcherSheet.tsx')).toMatch(/^ {2}row: \{[^}]*paddingVertical: t\.spacing\[2\]/m);
  });

  // VoiceOver reads the higher frame first, so the heading must not start below the 44 pt button beside it.
  it('makes a section heading as tall as its button, and no taller where it stands alone', () => {
    const styles = read('components/crew/styles.ts');
    const padding = Number(styles.match(/sectionLabelFlush: \{[^}]*paddingVertical: (\d+)/)?.[1]);
    // The line of a SectionLabel, as typeStyle rounds it.
    const height = Math.round(typeRoles.label.size * typeRoles.label.lineHeight) + padding * 2;
    expect(height).toBeGreaterThanOrEqual(44);
    expect(height).toBeLessThan(46);
    expect(styles).toMatch(new RegExp(`sectionLabelAlone: \\{\\s*marginVertical: -${padding},`));
    const status = read('components/CrewStatus.tsx');
    expect(status).toContain('<SectionLabel style={crewStyles.sectionLabelFlush}>');
    expect(status).toContain('readOnly && crewStyles.sectionLabelAlone');
    expect(read('components/CrewPolls.tsx')).toContain('ended ? <View style={crewStyles.sectionLabelAlone}>{heading}</View>');
  });
});
