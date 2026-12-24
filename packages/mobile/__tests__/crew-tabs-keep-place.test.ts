import { describe, expect, it } from 'vitest';
import { read } from './read-source';

// Mobile vitest has no RN renderer, so these read the sources. hooks/useKeptScroll.test.ts runs the scroll rules.
const screen = read('app/(tabs)/crew.tsx');

describe('crew tab switch', () => {
  it('fades the section in and skips the entrance of the rows inside it', () => {
    expect(read('components/crew/CrewSection.tsx')).toMatch(
      /entering=\{reduceMotion \? undefined : FadeIn\.duration\(motionDuration\.fast\)\}>\s*<LayoutAnimationConfig skipEntering>\{children\}<\/LayoutAnimationConfig>/,
    );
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

  it.each(['Plan', 'Find', 'Money'])('a form that opens on %s wins over the kept place', (name) => {
    const src = read(`components/crew/Crew${name}Tab.tsx`);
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
