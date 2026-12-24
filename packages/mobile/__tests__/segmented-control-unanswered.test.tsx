// @ts-expect-error -- @types/react-dom is not a mobile dependency; the call below is typed by usage
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import SegmentedControl from '../components/SegmentedControl';

vi.mock('react-native', () => ({
  Text: ({ children }: { children?: ReactNode }) => children ?? null,
  View: ({ children, style }: { children?: ReactNode; style?: unknown }) => (
    <div className={[style].flat().join(' ')}>{children}</div>
  ),
  useWindowDimensions: () => ({ width: 390, height: 844 }),
}));
vi.mock('react-native-reanimated', () => ({ default: { View: 'div' } }));
vi.mock('../hooks/useTokens', () => ({
  // Each style reads as its own name.
  makeStyles: () => () => new Proxy({}, { get: (_, name) => name }),
  typeStyle: () => ({}),
  useTokens: () => ({ colors: { text: {} } }),
}));
vi.mock('../hooks/useReduceMotion', () => ({ useReduceMotion: () => false }));
vi.mock('../hooks/useHaptics', () => ({ useHaptics: () => ({}) }));
vi.mock('../lib/tabRole', () => ({ TAB_ROLE: 'button' }));
vi.mock('../components/PressableScale', () => ({ default: ({ children }: { children?: ReactNode }) => children ?? null }));

const OPTIONS = [
  { value: 'going', label: 'Going' },
  { value: 'maybe', label: 'Maybe' },
  { value: 'no', label: 'Not going' },
];

it.each([
  ['draws an edge on every segment while nothing is chosen', 'none', 3, 0],
  // Not measured yet: the thumb stands in, and an edge here would flash on every other screen.
  ['draws the thumb alone once an option is chosen', 'maybe', 0, 1],
])('%s', (_name, value, edges, thumbs) => {
  const html: string = renderToStaticMarkup(<SegmentedControl options={OPTIONS} value={value} onChange={() => {}} />);
  expect(html.match(/segmentEdge/g) ?? []).toHaveLength(edges);
  expect(html.match(/thumbUnmeasured/g) ?? []).toHaveLength(thumbs);
});
