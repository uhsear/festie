import { describe, expect, it } from 'vitest';
import { read } from './read-source';

describe('plain settings words', () => {
  it('turns the battery icon amber only while Save battery is on', () => {
    const src = read('components/LowPowerControls.tsx');
    expect(src).toContain('color={lowPowerMode ? t.colors.accent.amber : t.colors.text.secondary}');
  });

  it('keeps no old setting name in the shared strings', () => {
    const shared = ['constants/accountSettings.ts', 'constants/config.ts', 'utils/notificationSettings.ts', 'utils/liveLocation.ts']
      .map((file) => read(`../shared/src/${file}`))
      .join('\n');
    const old = [
      "label: 'Stage'",
      "label: 'Daylight'",
      'Match system',
      'Crew picks',
      'Set reminders',
      'Must See reminders',
      'Nudges from your crew',
      'nudges from your crew',
      'Crew re-forms',
      'Wrap and rating nudges',
      "'Low-power mode'",
      'low-power mode is on',
      'Turn off low-power mode',
      'Payment handles',
      'Third-party notices',
      'Deleted 30 days after you ask',
      'Settings & preferences',
      'Reduce Motion setting',
    ];
    expect(old.filter((name) => shared.includes(name))).toEqual([]);
  });
});
