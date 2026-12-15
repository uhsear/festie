import { describe, expect, it } from 'vitest';
// Source-level guards for the round 4 crew tools fixes. Mobile vitest runs in plain node
// with no RN renderer, so these read the files directly.
import { read } from './read-source';

describe('meeting points', () => {
  const src = read('components/CrewMeetingPoints.tsx');

  it('gates the keyboard path with the same canCreate as the Add button', () => {
    expect(src).toContain('if (!canCreate || createBusy) return;');
    expect(src.indexOf('const canCreate =')).toBeLessThan(src.indexOf('const handleCreate'));
  });

  it('has one add button when the list is empty', () => {
    expect(src).not.toMatch(/action=\{\{ label: 'Add meeting point'/);
  });

  it('names the time field with its value and the chip with its visible text', () => {
    expect(src).toContain("accessibilityLabel={`Meeting time, ${timeLabel ?? 'not set'}, change`}");
    expect(src).toContain('accessibilityLabel="No time"');
  });

  it('shows a retry line when past points fail to load', () => {
    expect(src).toContain('Couldn&apos;t load past points.');
    expect(src).toContain('setPastAttempt');
  });

  it('keeps meaning-bearing badges off the micro role', () => {
    expect(src).not.toMatch(/(coordChipText|recurBadgeText): \{\s+\.\.\.typeStyle\('micro'\)/);
  });
});

describe('crew form fields', () => {
  it.each(['CrewPolls', 'CrewExpenses', 'CrewPacking', 'CrewHomeBase', 'CrewPhotoLink'])(
    '%s takes its outline from the shared TextField',
    (name) => {
      expect(read(`components/${name}.tsx`)).toContain('<TextField');
    },
  );
  it.each(['CrewMeetingPoints', 'CrewRides'])(
    '%s outlines its inputs with border.input',
    (name) => {
      const src = read(`components/${name}.tsx`);
      expect(src).toMatch(/input: \{[^}]*borderColor: t\.colors\.border\.input/s);
    },
  );
});

describe('rides', () => {
  const src = read('components/CrewRides.tsx');

  it('follows the app theme in the iOS time picker', () => {
    expect(src).toContain('themeVariant={pickerTheme}');
    expect(src).toContain('textColor={t.colors.text.primary}');
  });

  it('has one create button when the list is empty and can clear a chosen day', () => {
    expect(src).not.toMatch(/action=\{\{ label: 'Offer a ride'/);
    expect(src).toContain('if (dayDate === d.date) {');
  });
});

describe('packing', () => {
  const src = read('components/CrewPacking.tsx');

  it('lets an iOS rename be cancelled without saving it', () => {
    expect(src).toContain('Cancel renaming');
    expect(src).toMatch(/onPressIn=\{\(\) => \{\s+cancelEditRef\.current = true;/);
  });

  it('shows a visible Item label', () => {
    expect(src).toContain('<Text style={styles.fieldLabel}>Item</Text>');
  });
});

describe('polls', () => {
  it('labels each option and falls back to the active crew members', () => {
    const src = read('components/CrewPolls.tsx');
    expect(src).toContain('{`Option ${i + 1}`}');
    expect(src).toContain('activeCrew?.members');
  });

  it('says so when a poll ends and a meeting point is created', () => {
    const src = read('components/CrewPolls.tsx');
    expect(src).toContain('is now a meeting point.');
  });

  it('marks the question as a heading and reads a closed decision first', () => {
    const src = read('components/CrewPollCard.tsx');
    expect(src).toContain('accessibilityRole="header"');
    expect(src.indexOf("isClosed && decision.kind !== 'none'")).toBeLessThan(src.indexOf('poll.options.map'));
  });
});

describe('sos and android text', () => {
  it('draws the SOS stack count in the danger text colour', () => {
    const src = read('components/CrewSos.tsx');
    expect(src).toMatch(/stackCount: \{[^}]*color: t\.colors\.text\.danger/s);
  });

  it('adds the sacrificial trailing space after icons', () => {
    expect(read('components/CrewSos.tsx')).toContain('Get directions </Text>');
    expect(read('components/CrewPollCard.tsx')).toContain('End poll </Text>');
    expect(read('components/CrewExpenses.tsx')).toContain('{c.label} </Text>');
  });
});
