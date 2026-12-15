import { describe, expect, it } from 'vitest';
import { read } from './read-source';

const TOOLS = ['CrewExpenses', 'CrewPacking', 'CrewRides', 'CrewPolls', 'CrewMeetingPoints'] as const;

describe('crew tools design sweep round 6', () => {
  it.each(TOOLS)('%s turns read-only on an archived festival (R6-81)', (name) => {
    const src = read(`components/${name}.tsx`);
    expect(src).toMatch(/import \{[^}]*useFestivalReadOnly[^}]*\} from '@festie\/shared\/hooks'/);
    expect(src).toContain('const readOnly = useFestivalReadOnly()');
    expect(src).toContain('crewFormCopy.readOnly');
  });

  it('CrewSos uses AppPressable and a non-destructive confirm (R6-85, R6-97)', () => {
    const src = read('components/CrewSos.tsx');
    expect(src).not.toContain('TouchableOpacity');
    expect(src).not.toContain("style: 'destructive'");
  });

  it('expense rows never print an empty payer name (R6-89)', () => {
    expect(read('components/CrewExpenses.tsx')).toContain("nameOf(e.paid_by) || e.paid_by_name || 'Someone'");
  });

  it('activity rows are one screen-reader stop (R6-67)', () => {
    expect(read('components/CrewActivity.tsx')).toMatch(/accessible\s+accessibilityLabel=\{`\$\{it\.username/);
  });

  it('the RSVP keeps one stable name (R6-92)', () => {
    expect(read('components/CrewMeetingPoints.tsx')).not.toContain('`Coming: ${point.label}`');
  });
});
