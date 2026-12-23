import { describe, expect, it } from 'vitest';
import { read } from './read-source';

const TOOLS = ['CrewExpenses', 'CrewPacking', 'CrewRides', 'CrewPolls', 'CrewMeetingPoints'] as const;

describe('crew tools design sweep round 5', () => {
  it.each(TOOLS)('%s waits for its section before showing an empty state (R5-84)', (name) => {
    const src = read(`components/${name}.tsx`);
    expect(src).toContain('CrewSectionPlaceholder');
    expect(src).toContain("status !== 'loaded'");
  });

  it.each([...TOOLS, 'CrewPollCard'])('%s uses AppPressable, not TouchableOpacity (R5-85)', (name) => {
    const src = read(`components/${name}.tsx`);
    expect(src).not.toContain('TouchableOpacity');
    expect(src).toContain('AppPressable');
  });

  it('moves from Name to Place, and Place ends with done and never saves (R5-96)', () => {
    const src = read('components/CrewMeetingPoints.tsx');
    expect(src).toContain('onSubmitEditing={() => locationRef.current?.focus()}');
    const place = src.slice(src.indexOf('testID="mp-location-input"'), src.indexOf('/>', src.indexOf('testID="mp-location-input"')));
    expect(place).toContain('returnKeyType="done"');
    expect(place).not.toContain('onSubmitEditing');
    expect(place).not.toContain('blurOnSubmit');
    expect(src).not.toMatch(/mp-location-input[\s\S]{0,400}onSubmitEditing=\{handleCreate\}/);
  });

  it('gives the packing, ride and poll forms a Return key action (R5-97)', () => {
    expect(read('components/CrewPacking.tsx')).toContain('onSubmitEditing={handleCreate}');
    expect(read('components/CrewRides.tsx')).toContain('onSubmitEditing={() => seatsRef.current?.focus()}');
    expect(read('components/CrewPolls.tsx')).toContain('optionRefs.current[0]?.focus()');
    expect(read('components/CrewExpenses.tsx')).toContain('amountRef.current?.focus()');
  });

  it('sends a null departure time when an edit clears day and time (R5-87)', () => {
    // The rule itself is unit tested in shared crewLogistics.test.ts.
    const src = read('components/CrewRides.tsx');
    expect(src).toContain('const request = rideFormRequest(');
    expect(src).toContain('savedDepartTime: offers.find((o) => o.id === editingId)?.depart_time');
  });

  it('uses the danger text colour for trash icons (R5-103)', () => {
    expect(read('components/CrewPacking.tsx')).toMatch(/trash-outline"[^>]*color=\{t\.colors\.text\.danger\}/);
    const rides = read('components/CrewRides.tsx');
    expect(rides).toMatch(/<RowActions[\s\S]{0,300}?label: 'Remove', destructive: true/);
    expect(rides).not.toContain('trash-outline');
  });

  it('renders ended poll options as plain results, not disabled buttons (R5-101)', () => {
    expect(read('components/CrewPollCard.tsx')).not.toContain('disabled={voting || isClosed}');
  });

  it('shares the planned hint and ride field copy with web (R5-106)', () => {
    expect(read('components/CrewExpenses.tsx')).toContain('crewFormCopy.expense.plannedHint');
    expect(read('components/CrewRides.tsx')).toContain('crewFormCopy.ride.driverPlaceholder');
  });
});
