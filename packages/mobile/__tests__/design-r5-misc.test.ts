// Source-level guards for design sweep r5 (R5gaps-27, -48, -66).
import { read } from './read-source';

describe('design r5 mobile misc (source-level guards)', () => {
  it('Appearance checks the painted theme when "Match system" is hidden', () => {
    expect(read('app/settings/[section].tsx')).toContain("(!canMatchSystem && themeMode === 'system' ? theme : themeMode)");
  });

  it('snooze and first reminder share one title builder, with a started-at form', () => {
    const src = read('hooks/useLocalReminders.ts');
    expect(src).toContain('reminderTitle(name, entry.leadMinutes)');
    expect(src).toContain('reminderTitle(name, minutes,');
    expect(src).toContain('started at ${startLabel}');
    expect(src).not.toContain('is starting now');
  });

  it('TBA pick buttons are 44 dp targets with a text label beside the icon', () => {
    const src = read('components/TBASection.tsx');
    expect(src).toMatch(/pickButton: \{[^}]*minWidth: 44,\s*minHeight: 44/);
    expect(src).toContain('{option.short}');
  });
});
