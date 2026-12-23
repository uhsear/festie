import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, it, expect, vi } from 'vitest';
import { read } from './read-source';

const tsxUnder = (dir: string): string[] =>
  readdirSync(join(__dirname, '..', dir), { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.tsx'))
    .map((name) => `${dir}/${name.replaceAll('\\', '/')}`);

const SITES = [
  'components/CrewTabBar.tsx',
  'components/SegmentedControl.tsx',
  'components/TimelineView.tsx',
  'app/wrap.tsx',
  'app/plan-share.tsx',
  'app/admin/audit.tsx',
];

afterEach(() => {
  vi.doUnmock('react-native');
  vi.resetModules();
});

describe('TAB_ROLE', () => {
  it.each([
    ['ios', 'button'],
    ['android', 'tab'],
  ])('on %s is %s', async (OS, role) => {
    vi.resetModules();
    vi.doMock('react-native', () => ({ Platform: { OS } }));
    expect((await import('../lib/tabRole')).TAB_ROLE).toBe(role);
  });
});

describe('tab controls', () => {
  it('pass no literal "tab" role, which iOS reads as plain text', () => {
    const offenders = [...tsxUnder('app'), ...tsxUnder('components')].filter((file) =>
      /accessibilityRole=\{?\s*['"]tab['"]/.test(read(file)),
    );
    // The organization switcher keeps its literal: organizer-home-r8.test.ts pins it.
    expect(offenders).toEqual(['app/manage/index.tsx']);
  });

  it.each(SITES)('%s uses TAB_ROLE and still says which one is selected', (file) => {
    const src = read(file);
    const roles = src.match(/accessibilityRole=\{TAB_ROLE\}/g) ?? [];
    const states = src.match(/accessibilityRole=\{TAB_ROLE\}\s+accessibilityState=\{\{ selected:/g) ?? [];
    expect(roles.length).toBeGreaterThan(0);
    expect(states).toHaveLength(roles.length);
  });

  it('SegmentedControl speaks a11yLabel when the option has one', () => {
    expect(read('components/SegmentedControl.tsx')).toContain('accessibilityLabel={option.a11yLabel ?? option.label}');
  });

  it('CrewMyDays names the day after the visible answer', () => {
    expect(read('components/CrewMyDays.tsx')).toContain('a11yLabel: `${option.label}, ${formatDayChip(day).label}`');
  });
});
