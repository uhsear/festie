import { describe, expect, it } from 'vitest';
import { read } from './read-source';

// Mobile vitest has no RN renderer, so these read the sources. hooks/useKeptScroll.test.ts runs the scroll rules.
const screen = read('app/(tabs)/crew.tsx');

describe('crew tab switch', () => {
  it('shows the section at once and skips the entrance of the rows inside it', () => {
    const section = read('components/crew/CrewSection.tsx');
    expect(section).toMatch(/<View style=\{styles\.flex1\}>\s*<LayoutAnimationConfig skipEntering>\{children\}<\/LayoutAnimationConfig>\s*<\/View>/);
    expect(section).not.toMatch(/entering=|FadeIn/);
  });

  it.each(['Members', 'Plan', 'Find', 'Money'])('%s stands in the section alone, without the SOS row', (name) => {
    const src = read(`components/crew/Crew${name}Tab.tsx`);
    expect(src).toMatch(/return \(\s*<CrewSection>\s*<(ScrollView|FlatList)\b/);
    expect(src).not.toContain('<SosControl');
  });

  it.each(['CrewActivity', 'CrewExpenses', 'CrewPollCard', 'CrewRides'])('%s rows do not enter one after another', (name) => {
    expect(read(`components/${name}.tsx`)).not.toMatch(/staggerDelay|\.delay\(/);
  });
});

describe('crew tab place', () => {
  it.each([['Members', 'members'], ['Plan', 'plan'], ['Find', 'find'], ['Money', 'money']])('%s keeps its own place', (name, key) => {
    const src = read(`components/crew/Crew${name}Tab.tsx`);
    expect(src).toContain(`useKeptScroll(sectionPlaces, '${key}', `);
    expect(src).toContain('{...keptScroll.handlers}');
  });

  it('the packing form that opens on Plan wins over the kept place', () => {
    const src = read('components/crew/CrewPlanTab.tsx');
    const release = src.indexOf('keptScroll.release();');
    expect(release).toBeGreaterThan(-1);
    expect(release).toBeLessThan(src.indexOf('animated: !reduceMotion'));
  });

  it('starts at the top for another crew and for a link to a section', () => {
    expect(screen).toMatch(/sectionPlaces\.current = \{\};\s*\}, \[activeCrew\?\.id\]\);/);
    expect(screen).toContain('sectionPlaces.current[next] = 0;');
  });
});

describe('set report sheet', () => {
  it('stays mounted to slide out, and each open is a new form', () => {
    const src = read('app/set/[setId].tsx');
    expect(src).toMatch(/<SetReportSheet\s+key=\{report\.opens\}\s+visible=\{report\.open\}/);
    expect(src).toContain('setReport(({ opens }) => ({ open: true, opens: opens + 1 }))');
  });
});
