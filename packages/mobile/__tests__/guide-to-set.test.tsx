// @ts-expect-error -- @types/react-dom is not a mobile dependency; the call below is typed by usage
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FestivalSet } from '@festie/shared/types';
import GuideToSet from '../components/guide/GuideToSet';

const h = vi.hoisted(() => ({ store: {} as Record<string, unknown>, fix: { coord: null as object | null, at: null as number | null }, now: 0, pushed: [] as unknown[], press: () => {} }));
vi.mock('react-native', () => ({ View: ({ children }: { children?: ReactNode }) => createElement('div', null, children) }));
vi.mock('expo-router', () => ({ useRouter: () => ({ push: (to: unknown) => h.pushed.push(to) }) }));
vi.mock('@festie/shared/stores', () => ({ useFestivalDataStore: (select: (s: object) => unknown) => select(h.store) }));
vi.mock('../hooks/useLastKnownFix', () => ({ useLastKnownFix: () => h.fix }));
vi.mock('../hooks/useNow', () => ({ useNow: () => h.now }));
vi.mock('../hooks/useTokens', () => ({ MAX_FONT_SCALE: 1.4 }));
vi.mock('../components/Button', () => ({
  default: ({ label, accessibilityLabel, onPress }: { label: string; accessibilityLabel: string; onPress: () => void }) => {
    h.press = onPress;
    return createElement('button', { 'aria-label': accessibilityLabel }, label);
  },
}));
vi.mock('../components/guide/GuidePanel', () => ({ nameInSentence: (name: string, max: number) => name.slice(0, max), Note: ({ text, icon }: { text: string; icon: string }) => createElement('p', { className: icon }, text) }));

// 9:00 in the evening in Orlando. The set starts at 9:45.
const NOW = Date.UTC(2027, 2, 7, 2);
const SET = { id: 's1', artist: 'Kestrel', stageId: 'mesa', startTime: '21:45', endTime: '22:45', date: '2027-03-06', dayDate: '2027-03-06' } as unknown as FestivalSet;
const mesa = { id: 'mesa', name: 'Mesa', latitude: 35, longitude: -86 };
const draw = (props: { named?: boolean } = {}): string => renderToStaticMarkup(<GuideToSet set={SET} {...props} />);
const metresAway = (m: number) => ({ latitude: 35 + m / 111_195, longitude: -86 });

beforeEach(() => {
  Object.assign(h, {
    now: NOW, pushed: [], fix: { coord: metresAway(400), at: NOW - 5_000 },
    store: { currentFestival: { id: 'f1', timeZone: 'America/New_York' }, stages: [mesa, { ...mesa, id: 'dune', name: 'Dune', latitude: 35.01 }], days: [{ date: '2027-03-06' }] },
  });
});

describe('Guide me to a set', () => {
  it('opens the guide to the stage, and names the stage for a screen reader', () => {
    expect(draw()).toContain('<button aria-label="Guide me to Mesa">Guide me</button>');
    h.press();
    expect(h.pushed).toEqual([{ pathname: '/compass', params: { to: 'stage:mesa' } }]);
  });

  it('shows the stage on the button where more than one set is on the screen', () => {
    expect(draw({ named: true })).toContain('>Guide me to Mesa</button>');
    h.store = { ...h.store, stages: [{ ...mesa, name: 'Kaleidoscope Amphitheatre by the lake' }] };
    expect(draw({ named: true })).toContain('aria-label="Guide me to Kaleidoscope Amphitheatre by the lake">Guide me to Kaleidoscope Amphitheatr</button>');
  });

  it('says when you will be there, and warns when that is late', () => {
    expect(draw()).toMatch(/<p class="time-outline">There by about [^<]*Kestrel starts [^<]*<\/p>/);
    h.now = NOW + 44 * 60_000;
    h.fix.at = h.now;
    expect(draw()).toMatch(/<p class="warning-outline">About \d+ min late\. Kestrel starts /);
  });

  it('leaves the line out without a recent position', () => {
    h.fix = { coord: null, at: null };
    expect(draw()).not.toContain('<p');
    h.fix = { coord: metresAway(400), at: NOW - 60 * 60_000 };
    expect(draw()).not.toContain('<p');
  });

  it('has no button for a stage without a place, or with the placeholder that several stages share', () => {
    h.store = { ...h.store, stages: [{ ...mesa, latitude: null }] };
    expect(draw()).toBe('');
    h.store = { ...h.store, stages: [mesa, { ...mesa, id: 'dune' }, { ...mesa, id: 'reef' }] };
    expect(draw()).toBe('');
  });
});
