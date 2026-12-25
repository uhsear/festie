// @ts-expect-error -- @types/react-dom is not a mobile dependency; the call below is typed by usage
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { FestivalSet, Stage } from '@festie/shared/types';
import TBASection from '../components/TBASection';

const mocks = vi.hoisted(() => {
  const token: object = new Proxy({}, { get: () => token });
  type Props = { children?: ReactNode; accessibilityRole?: string; accessibilityState?: { expanded?: boolean } };
  return {
    token,
    text: ({ children, accessibilityRole }: Props) => (accessibilityRole === 'header' ? ['[h]', children] : children),
    view: ({ children }: Props) => children ?? null,
    button: ({ children, accessibilityState }: Props) => (accessibilityState?.expanded === undefined ? children : ['[toggle]', children]),
  };
});

vi.mock('react-native', () => ({ View: mocks.view, Text: mocks.text, useWindowDimensions: () => ({ width: 390 }) }));
vi.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
vi.mock('@festie/shared/hooks', () => ({ useOtherPicks: () => [] }));
vi.mock('../hooks/useTokens', () => ({
  MAX_FONT_SCALE: 1.4,
  makeStyles: () => () => mocks.token,
  typeStyle: () => ({}),
  useTokens: () => ({ colors: mocks.token, iconSize: {}, spacing: { 2: 8, 4: 16 } }),
}));
vi.mock('../components/AppPressable', () => ({ default: mocks.button }));
vi.mock('../components/Avatar', () => ({ default: () => null }));
vi.mock('../components/PriorityIcon', () => ({ default: () => null }));
vi.mock('../components/ArtistName', () => ({
  default: ({ set }: { set: FestivalSet }) => set.artists![0]!.name,
  artistOpenActions: () => ({}),
}));

const stages = [{ id: 'st1', name: 'Bunker' }] as unknown as Stage[];
const set = (startTime: string) =>
  ({ id: `s${startTime}`, stageId: 'st1', artists: [{ name: 'Nova' }], startTime, endTime: '' }) as unknown as FestivalSet;
// The Schedule tab keeps this section mounted across days, so its state is still the collapsed one of a timed day.
const collapsed = (sets: FestivalSet[], allTba: boolean) =>
  renderToStaticMarkup(
    <TBASection
      sets={sets}
      stages={stages}
      canPick={false}
      currentFestival={null}
      getMyPick={() => null}
      getStageColor={() => '#123456'}
      onSavePick={() => {}}
      onOpenDetail={() => {}}
      allTba={allTba}
    />,
  ) as string;

describe('untimed sets after a change of day', () => {
  it('stay behind the toggle on a day that has timed sets', () => {
    const html = collapsed([set('20:00')], false);
    expect(html).toContain('[toggle]End times not announced yet');
    expect(html).not.toContain('Nova');
  });

  it('show at once, with no toggle, on a day where every set has only a start', () => {
    const html = collapsed([set('20:00')], true);
    expect(html).toContain('[h]End times not announced yet');
    expect(html).toContain('Nova8 PM');
    expect(html).not.toContain('[toggle]');
  });

  it('show under the "not out yet" heading on a day with no time at all', () => {
    const html = collapsed([set('')], true);
    expect(html).toContain('[h]Set times');
    expect(html).toContain('Nova');
    expect(html).not.toContain('[toggle]');
  });
});
