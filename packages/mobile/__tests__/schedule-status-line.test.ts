import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AGING_MAX_AGE_MS, LIVE_MAX_AGE_MS } from '@festie/shared/utils';
import { read } from './read-source';

const h = vi.hoisted(() => ({ readOnly: false, offlineMode: false, pendingSync: 0, cachedAt: 0 }));

// No React renderer in this node harness: every hook is mocked, so the chip is called as a plain function.
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useEffect: () => {},
  useState: (value: unknown) => [value, () => {}],
}));
vi.mock('react-native', () => ({ View: 'View', Text: 'Text' }));
vi.mock('@festie/shared/hooks', () => ({ useFestivalReadOnly: () => h.readOnly }));
vi.mock('@festie/shared/stores', () => ({
  useCrewStore: (sel: (s: unknown) => unknown) => sel({ _cachedAt: h.cachedAt }),
  useFestivalDataStore: (sel: (s: unknown) => unknown) => sel({ _festivalCachedAt: h.cachedAt }),
  useUIStore: (sel: (s: unknown) => unknown) => sel({ offlineMode: h.offlineMode, pendingSync: h.pendingSync }),
}));
vi.mock('../hooks/useTokens', () => ({
  MAX_FONT_SCALE: 1.4,
  makeStyles: () => () => ({}),
  useTokens: () => ({
    colors: { text: { muted: 'muted' }, confidence: { live: 'green', aging: 'amber', stale: 'grey' } },
  }),
}));

const { default: FreshnessChip } = await import('../components/FreshnessChip');

type Node = ReactElement<{ children: (Node | null)[]; accessibilityLabel?: string }>;

/** What the chip draws: null, or whether the age and the queued badge show, and the spoken label. */
function chip(surface: 'schedule' | 'crew') {
  const out = FreshnessChip({ surface }) as Node | null;
  if (!out) return null;
  const [age, queued] = out.props.children;
  return { age: !!age, queued: !!queued, label: out.props.accessibilityLabel };
}

beforeEach(() => {
  Object.assign(h, { readOnly: false, offlineMode: false, pendingSync: 0, cachedAt: Date.now() });
});

describe('Lineup and Picks header status line', () => {
  it('ScheduleControls renders one status line, not a freshness chip beside a separate save chip', () => {
    const src = read('components/schedule/ScheduleControls.tsx');
    expect(src).toContain('<ScheduleStatusLine showSave={!!currentProfile} />');
    expect(src).not.toContain('<SaveStatusChip');
    expect(src).not.toContain('<FreshnessChip');
  });

  it('the line takes no room of its own, with the save chip last', () => {
    const src = read('components/ScheduleStatusLine.tsx');
    expect(src).toContain('<FreshnessChip surface="schedule" />');
    expect(src.indexOf('<SaveStatusChip />')).toBeGreaterThan(src.indexOf('<FreshnessChip'));
    expect(src).not.toContain('minHeight');
  });
});

describe('freshness chip on the schedule surfaces', () => {
  it('stays away while the data is live or aging', () => {
    expect(chip('schedule')).toBeNull();
    h.cachedAt = Date.now() - LIVE_MAX_AGE_MS - 1;
    expect(chip('schedule')).toBeNull();
  });

  it('shows the age for stale data, but not for a read-only festival', () => {
    h.cachedAt = Date.now() - AGING_MAX_AGE_MS - 1;
    expect(chip('schedule')).toMatchObject({ age: true, queued: false });
    h.readOnly = true;
    expect(chip('schedule')).toBeNull();
  });

  it('always shows the age offline', () => {
    h.offlineMode = true;
    expect(chip('schedule')).toMatchObject({ age: true, queued: false });
    h.readOnly = true;
    expect(chip('schedule')).toMatchObject({ age: true, queued: false });
  });

  it('shows only the badge when a queued change is the only news, and both when the age is news too', () => {
    h.pendingSync = 2;
    expect(chip('schedule')).toEqual({ age: false, queued: true, label: '2 changes queued' });
    h.offlineMode = true;
    const both = chip('schedule');
    expect(both).toMatchObject({ age: true, queued: true });
    expect(both?.label).toMatch(/, 2 changes queued$/);
  });
});

describe('freshness chip on the crew surfaces', () => {
  it('keeps the age at every state, since it matters for locations', () => {
    expect(chip('crew')).toMatchObject({ age: true });
    h.readOnly = true;
    expect(chip('crew')).toMatchObject({ age: true });
  });

  it('draws the aging ring in the muted text colour, not in the amber of a warning', () => {
    h.cachedAt = Date.now() - LIVE_MAX_AGE_MS - 1;
    const drawn = JSON.stringify(FreshnessChip({ surface: 'crew' }));
    expect(drawn).toContain('"borderColor":"muted","borderStyle":"solid"');
    expect(drawn).not.toContain('amber');
  });
});
