// @ts-expect-error -- @types/react-dom is not a mobile dependency; the call below is typed by usage
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import CrewMyDays from '../components/CrewMyDays';
import { read } from './read-source';

const mocks = vi.hoisted(() => ({
  state: { crewDaysLoaded: false, setMyDays: () => Promise.resolve('sent') } as Record<string, unknown>,
  ended: false,
  options: [] as { label: string; a11yLabel?: string; disabled?: boolean }[],
  host: ({ children }: { children?: ReactNode }) => children ?? null,
}));

vi.mock('react-native', () => ({
  Text: mocks.host,
  View: mocks.host,
  useWindowDimensions: () => ({ width: 390, height: 844 }),
}));
vi.mock('@festie/shared/stores', () => ({
  retryCrewDays: () => () => {},
  useCrewStore: (selector: (s: Record<string, unknown>) => unknown) => selector(mocks.state),
  useUIStore: {},
}));
vi.mock('@festie/shared/hooks', () => ({ useCrewDaysIndex: () => new Map(), useFestivalEnded: () => mocks.ended }));
vi.mock('../hooks/useTokens', () => ({
  MAX_FONT_SCALE: 1,
  makeStyles: () => () => ({}),
  typeStyle: () => ({}),
  useLargeText: () => false,
}));
vi.mock('../components/SegmentedControl', () => ({
  default: ({ options }: { options: typeof mocks.options }) => {
    mocks.options.push(...options);
    return null;
  },
}));

const DAYS = [
  { id: 'd0', festivalId: 'f1', date: '2026-11-06', label: 'Friday' },
  { id: 'd1', festivalId: 'f1', date: '2026-11-07', label: 'Saturday' },
];

describe('CrewMyDays before the saved days are read', () => {
  beforeEach(() => {
    mocks.options.length = 0;
  });

  // An answer sends the full set, so one given before the read would delete the other saved days.
  it.each([false, true])('takes answers only when crewDaysLoaded is true: %s', (loaded) => {
    mocks.state.crewDaysLoaded = loaded;
    renderToStaticMarkup(<CrewMyDays crewId="c1" myUserId="u1" days={DAYS as never} />);
    expect(mocks.options).toHaveLength(6);
    for (const option of mocks.options) expect(option.disabled).toBe(!loaded);
  });

  it('says the date in each answer, so two Fridays differ, and hides the printed day', () => {
    const fridays = [DAYS[0], { ...DAYS[0], id: 'd7', date: '2026-11-13' }];
    renderToStaticMarkup(<CrewMyDays crewId="c1" myUserId="u1" days={fridays as never} />);
    const going = mocks.options.filter(({ label }) => label === 'Going').map(({ a11yLabel }) => a11yLabel);
    expect(going).toEqual(['Going, Friday, November 6', 'Going, Friday, November 13']);
    expect(read('components/CrewMyDays.tsx')).toMatch(
      /accessibilityElementsHidden importantForAccessibility="no-hide-descendants">\s*<Text style=\{styles\.dayLabel\}/,
    );
  });

  it('asks for no days once the festival is over', () => {
    mocks.ended = true;
    expect(renderToStaticMarkup(<CrewMyDays crewId="c1" myUserId="u1" days={DAYS as never} />)).toBe('');
    mocks.ended = false;
  });

  // Static markup runs no effects, so the retry is checked in the source.
  it('reads the days again while they are not loaded', () => {
    expect(read('components/CrewMyDays.tsx')).toContain('daysLoaded ? undefined : retryCrewDays(crewId)');
  });
});
