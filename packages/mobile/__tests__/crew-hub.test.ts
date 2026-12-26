import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';

const src = readFileSync(join(__dirname, '..', 'app/crew-plan.tsx'), 'utf8');

describe('crew-plan hub source guards', () => {
  it.each([
    'useCrewHub(',
    'useFestivalCrew(',
    '<CrewTopPicksCard />',
    'Crew mix',
    'Where everyone is',
    'Open polls',
    '/set/${',
    'Ask ',
  ])('contains %s', (needle) => {
    expect(src).toContain(needle);
  });
  it.each(['variant="ghost"', 'buildSlots(', 'trophy'])('does not contain %s', (needle) => {
    expect(src).not.toContain(needle);
  });
});

describe('top picks card', () => {
  const card = readFileSync(join(__dirname, '..', 'components/crew/CrewTopPicksCard.tsx'), 'utf8');
  const tab = readFileSync(join(__dirname, '..', 'components/crew/CrewPlanTab.tsx'), 'utf8');

  it.each(['useCrewHub(', 'CREW_TOP_PICKS_TITLE', '/set/${'])('contains %s', (needle) => {
    expect(card).toContain(needle);
  });
  it.each(['variant="ghost"', 'buildSlots(', 'trophy', 'numberOfLines', 'TouchableOpacity'])('does not contain %s', (needle) => {
    expect(card).not.toContain(needle);
  });

  it('wraps its heading inside the card at large text', () => {
    expect(card).toMatch(/ {2}cardTitle: \{[^}]*flexShrink: 1,/);
  });

  it('gives way to the fallback before the festival ends and for a crew of one', () => {
    expect(card).toContain('if (!hub.isPast || hub.memberCount < 2) return fallback;');
  });

  it('leads the Plan tab only for the crew of an archived festival, and the Crew plan row stays otherwise', () => {
    expect(tab).toContain('const crewFits = useCurrentFestivalCrew() !== null;');
    expect(tab).toContain('{readOnly && crewFits ? <CrewTopPicksCard fallback={planRow} /> : planRow}');
    expect(tab.indexOf('<CrewTopPicksCard')).toBeLessThan(tab.indexOf('testID="crew-action-compare-grid"'));
    expect(tab).not.toContain('useCrewHub');
  });
});
